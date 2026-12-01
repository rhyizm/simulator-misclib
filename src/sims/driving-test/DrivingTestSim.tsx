"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DT,
  REFERENCE_PER_100K,
  TOTAL_MONTHS,
  aggregatePair,
  createSim,
  getStats,
  isFinished,
  makeDrivers,
  step,
  sweepPassMark,
  type AggregateStats,
  type Policy,
  type SimParams,
  type SimState,
  type SimStats,
} from "./model";
import { POLICIES, POLICY_IDS, getScenario, scenarios, type PolicyId } from "./scenarios";
import { CANVAS_H, CANVAS_W, renderSim, type RenderTheme } from "./render";
import { TimeChart, type ChartSeries, type Metric } from "./TimeChart";
import { SweepChart, type SweepSeries } from "./SweepChart";

type World = "a" | "b";
/** 1 秒あたりに進む月数 */
type Speed = 0.5 | 1 | 3;

const WORLD_COLOR: Record<World, string> = { a: "var(--series-1)", b: "var(--series-2)" };
const SWEEP_MARKS = [50, 60, 70, 80, 90];

function readTheme(el: HTMLElement): RenderTheme {
  const cs = getComputedStyle(el);
  const v = (name: string) => cs.getPropertyValue(name).trim();
  return {
    bg: v("--card"),
    fg: v("--foreground"),
    muted: v("--muted"),
    border: v("--border"),
    grid: v("--grid"),
    passed: v("--series-3"),
    retake: v("--series-4"),
    limited: v("--series-7"),
    crash: v("--series-8"),
  };
}

function fmt(v: number, digits = 1): string {
  if (!Number.isFinite(v)) return "–";
  return v.toFixed(digits);
}

function fmtPct(v: number, digits = 0): string {
  if (!Number.isFinite(v)) return "–";
  return `${(v * 100).toFixed(digits)}%`;
}

function describePolicy(p: Policy): string {
  const parts: string[] = [];
  const r = p.rules;
  if (!r.pedalTask && r.check === 0) {
    parts.push(`一時停止・右左折・段差乗り上げなど。一時不停止 (大) は -${r.stopBig}`);
  } else {
    parts.push(`「方向変換」を追加し、安全不確認 -${r.check}、一時不停止 (大) -${r.stopBig}`);
  }
  parts.push(Number.isFinite(p.maxAttempts) ? `受検は ${p.maxAttempts} 回まで` : "期限までは何度でも受け直せる");
  if (p.supportCar) parts.push("落ちても自動ブレーキなどのついた車に限って運転を続けられる");
  return parts.join("。");
}

export function DrivingTestSim() {
  const [scenarioId, setScenarioId] = useState(scenarios[0].id);
  const [speed, setSpeed] = useState<Speed>(1);
  const [playing, setPlaying] = useState(false);
  const [autoStarted, setAutoStarted] = useState(false);
  const [seedOffset, setSeedOffset] = useState(0);
  const [policyIds, setPolicyIds] = useState<Record<World, PolicyId> | null>(null);
  const [passMark, setPassMark] = useState<number | null>(null);
  const [visible, setVisible] = useState<number | null>(null);
  const [metric, setMetric] = useState<Metric>("crashes");
  const [stats, setStats] = useState<Record<World, SimStats> | null>(null);
  const [chartSeries, setChartSeries] = useState<ChartSeries[]>([]);
  const [agg, setAgg] = useState<Record<World, AggregateStats> | null>(null);
  const [aggBusy, setAggBusy] = useState(false);
  const [sweep, setSweep] = useState<SweepSeries[] | null>(null);
  const [sweepBusy, setSweepBusy] = useState(false);

  const scenario = getScenario(scenarioId);
  const params = useMemo<SimParams>(() => {
    const base = scenario.params;
    return {
      ...base,
      seed: base.seed + seedOffset,
      passMark: passMark ?? base.passMark,
      visible: visible ?? base.visible,
    };
  }, [scenario, seedOffset, passMark, visible]);

  const ids = policyIds ?? { a: scenario.policies[0], b: scenario.policies[1] };
  const policies = useMemo<Record<World, Policy>>(
    () => ({ a: POLICIES[ids.a], b: POLICIES[ids.b] }),
    [ids.a, ids.b],
  );

  const simsRef = useRef<Record<World, SimState> | null>(null);
  const canvasRefs = useRef<Record<World, HTMLCanvasElement | null>>({ a: null, b: null });
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);
  const accRef = useRef(0);
  const speedRef = useRef(speed);
  const themeRef = useRef<RenderTheme | null>(null);

  const draw = useCallback(() => {
    const sims = simsRef.current;
    if (!sims) return;
    for (const w of ["a", "b"] as const) {
      const canvas = canvasRefs.current[w];
      if (!canvas) continue;
      const ctx = canvas.getContext("2d");
      if (!ctx) continue;
      if (!themeRef.current) themeRef.current = readTheme(canvas);
      const dpr = window.devicePixelRatio || 1;
      if (canvas.width !== CANVAS_W * dpr) {
        canvas.width = CANVAS_W * dpr;
        canvas.height = CANVAS_H * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderSim(ctx, sims[w], themeRef.current);
    }
  }, []);

  const publish = useCallback(() => {
    const sims = simsRef.current;
    if (!sims) return;
    setStats({ a: getStats(sims.a), b: getStats(sims.b) });
    setChartSeries([
      { name: sims.a.policy.name, color: WORLD_COLOR.a, points: sims.a.series.slice() },
      { name: sims.b.policy.name, color: WORLD_COLOR.b, points: sims.b.series.slice() },
    ]);
  }, []);

  /** シミュレーションを作り直して描画する。2 つの世界は同じ 1,000 人 */
  const reset = useCallback(() => {
    const drivers = makeDrivers(params);
    simsRef.current = { a: createSim(params, policies.a, drivers), b: createSim(params, policies.b, drivers) };
    accRef.current = 0;
    lastTsRef.current = null;
    draw();
  }, [params, policies, draw]);

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  // パラメータが変わったら最初から
  useEffect(() => {
    reset();
    const id = requestAnimationFrame(() => {
      setAgg(null);
      setSweep(null);
      publish();
    });
    return () => cancelAnimationFrame(id);
  }, [reset, publish]);

  // ページを開いたら自動で再生する (動きを減らす設定の人は除く)
  useEffect(() => {
    if (autoStarted) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const id = requestAnimationFrame(() => {
      setAutoStarted(true);
      if (!reduced) setPlaying(true);
    });
    return () => cancelAnimationFrame(id);
  }, [autoStarted]);

  // ダークモード切替に追従
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      themeRef.current = null;
      draw();
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [draw]);

  // アニメーションループ
  useEffect(() => {
    if (!playing) {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      lastTsRef.current = null;
      return;
    }
    let lastPublish = 0;
    const loop = (ts: number) => {
      const sims = simsRef.current;
      if (!sims) return;
      if (lastTsRef.current === null) lastTsRef.current = ts;
      const real = Math.min(0.1, (ts - lastTsRef.current) / 1000);
      lastTsRef.current = ts;
      accRef.current += real * speedRef.current;
      let n = 0;
      while (accRef.current >= DT && n < 100) {
        step(sims.a, DT);
        step(sims.b, DT);
        accRef.current -= DT;
        n++;
      }
      draw();
      if (ts - lastPublish > 200) {
        lastPublish = ts;
        publish();
      }
      if (isFinished(sims.a) && isFinished(sims.b)) {
        publish();
        setPlaying(false);
        return;
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [playing, draw, publish]);

  const finished = stats ? stats.a.t >= TOTAL_MONTHS - 1e-9 : false;

  const runAggregate = () => {
    setAggBusy(true);
    setTimeout(() => {
      const [a, b] = aggregatePair(params, policies.a, policies.b, 100);
      setAgg({ a, b });
      setAggBusy(false);
    }, 20);
  };

  const runSweep = () => {
    setSweepBusy(true);
    setTimeout(() => {
      const [a, b] = sweepPassMark(params, [policies.a, policies.b], SWEEP_MARKS, 30);
      setSweep([
        { name: policies.a.name, color: WORLD_COLOR.a, points: a },
        { name: policies.b.name, color: WORLD_COLOR.b, points: b },
      ]);
      setSweepBusy(false);
    }, 20);
  };

  return (
    <section className="space-y-4" aria-label="75 歳以上の運転技能検査のシミュレーション">
      {/* シナリオ選択 */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="シナリオ">
          {scenarios.map((sc) => (
            <button
              key={sc.id}
              type="button"
              role="tab"
              aria-selected={sc.id === scenarioId}
              onClick={() => {
                setScenarioId(sc.id);
                setPolicyIds(null);
                setPlaying(true);
              }}
              className={`rounded-lg border px-3 py-1.5 text-sm ${
                sc.id === scenarioId
                  ? "border-accent bg-accent-soft font-semibold"
                  : "border-border text-muted hover:text-foreground"
              }`}
            >
              {sc.name}
            </button>
          ))}
        </div>
        <p className="mt-3 text-sm text-muted">{scenario.description}</p>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              if (finished) {
                reset();
                setAgg(null);
                publish();
              }
              setPlaying((p) => !p);
            }}
            className="rounded-lg bg-accent px-4 py-1.5 text-sm font-semibold text-accent-fg hover:opacity-90"
          >
            {playing ? "一時停止" : finished ? "もう一度" : "再生"}
          </button>
          <button
            type="button"
            onClick={() => {
              reset();
              setAgg(null);
              publish();
              setPlaying(true);
            }}
            className="rounded-lg border border-border px-3 py-1.5 text-sm hover:border-accent"
          >
            最初から
          </button>
          <button
            type="button"
            onClick={() => {
              setSeedOffset((s) => s + 1);
              setPlaying(true);
            }}
            className="rounded-lg border border-border px-3 py-1.5 text-sm hover:border-accent"
            title="乱数の種を変えて、別の 1,000 人で試す"
          >
            別の 1,000 人で
          </button>
          <div className="ml-auto flex items-center gap-1 text-xs" role="group" aria-label="再生速度">
            <span className="text-muted">速度</span>
            {([0.5, 1, 3] as const).map((sp) => (
              <button
                key={sp}
                type="button"
                aria-pressed={speed === sp}
                onClick={() => setSpeed(sp)}
                className={`rounded-md border px-2 py-1 ${
                  speed === sp ? "border-accent bg-accent-soft" : "border-border text-muted hover:text-foreground"
                }`}
              >
                {sp} か月/秒
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs text-muted">合格点 {params.passMark} 点 (いまは 70 点。2 種免許は 80 点)</span>
            <input
              type="range"
              min={50}
              max={90}
              step={10}
              value={params.passMark}
              onChange={(e) => {
                setPassMark(Number(e.target.value));
                setPlaying(true);
              }}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-xs text-muted">
              事故の起こしやすさのうち、試験で見える運転の衰えで決まる割合 {fmtPct(params.visible)}
            </span>
            <input
              type="range"
              min={0.05}
              max={0.95}
              step={0.05}
              value={params.visible}
              onChange={(e) => {
                setVisible(Number(e.target.value));
                setPlaying(true);
              }}
            />
          </label>
        </div>
      </div>

      {/* 2 つの世界 */}
      <div className="grid gap-4 md:grid-cols-2">
        {(["a", "b"] as const).map((w) => {
          const st = stats?.[w];
          const policy = policies[w];
          return (
            <div key={w} className="rounded-xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-block h-3 w-3 rounded-sm" style={{ background: WORLD_COLOR[w] }} aria-hidden />
                <label className="sr-only" htmlFor={`policy-${w}`}>
                  {w === "a" ? "左" : "右"}の世界の試験
                </label>
                <select
                  id={`policy-${w}`}
                  value={ids[w]}
                  onChange={(e) => {
                    setPolicyIds({ ...ids, [w]: e.target.value as PolicyId });
                    setPlaying(true);
                  }}
                  className="max-w-full rounded-md border border-border bg-card px-2 py-1 text-base font-bold"
                >
                  {POLICY_IDS.map((id) => (
                    <option key={id} value={id}>
                      {POLICIES[id].name}
                    </option>
                  ))}
                </select>
              </div>
              <p className="mt-1 text-xs text-muted">{describePolicy(policy)}。</p>
              <canvas
                ref={(el) => {
                  canvasRefs.current[w] = el;
                }}
                className="mx-auto mt-2 block h-auto w-full max-w-[420px]"
                style={{ aspectRatio: `${CANVAS_W} / ${CANVAS_H}` }}
                role="img"
                aria-label={`${policy.name}の世界で、1,000 人の試験の点数と本当の事故の起こしやすさ`}
              />
              <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-sm">
                <dt className="text-xs text-muted">1 回目で合格した人 (受けた人のうち)</dt>
                <dd className="text-right font-mono font-semibold">{st && st.firstPassRate > 0 ? fmtPct(st.firstPassRate) : "–"}</dd>
                <dt className="text-xs text-muted">合格した人のうち、受け直して受かった人</dt>
                <dd className="text-right font-mono font-semibold">{st && st.passed > 0 ? fmtPct(st.retakePassShare) : "–"}</dd>
                <dt className="text-xs text-muted">{policy.supportCar ? "サポカー限定になった人" : "試験で免許を失った人"}</dt>
                <dd className="text-right font-mono font-semibold">{st ? `${fmt(policy.supportCar ? st.limited : st.lost, 0)} 人` : "–"}</dd>
                <dt className="text-xs text-muted">試験を受けずに免許を返した人</dt>
                <dd className="text-right font-mono font-semibold">{st ? `${fmt(st.returned, 0)} 人` : "–"}</dd>
                <dt className="text-xs text-muted">人身事故 (1,000 人、ここまで)</dt>
                <dd className="text-right font-mono font-semibold">{st ? `${fmt(st.crashes, 0)} 件` : "–"}</dd>
                <dt className="text-xs text-muted">事故の起こしやすさ上位 10% のうち、止められた人</dt>
                <dd className="text-right font-mono font-semibold">{st ? fmtPct(st.topRiskStopped) : "–"}</dd>
              </dl>
            </div>
          );
        })}
      </div>

      <Legend />

      {chartSeries.length > 0 && <TimeChart series={chartSeries} metric={metric} onMetricChange={setMetric} />}

      {/* 統計 */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold">別の 1,000 人で 100 回 (10 万人) 回した平均</h3>
            <p className="text-xs text-muted">
              1,000 人では 2 年間の事故が十数件しかなく、偶然に左右されます。人を入れ替えて 100 回、合わせて 10 万人で回し、
              警察庁の追跡調査と同じ「10 万人あたり」で比べます。
            </p>
          </div>
          <button
            type="button"
            onClick={runAggregate}
            disabled={aggBusy}
            className="rounded-lg border border-border px-3 py-1.5 text-sm hover:border-accent disabled:opacity-50"
          >
            {aggBusy ? "計算中…" : agg ? "もう一度計算" : "10 万人で試す"}
          </button>
        </div>
        {agg && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="py-1 pr-3 font-semibold">1,000 人あたり</th>
                  <th className="py-1 pr-3 font-semibold">{policies.a.name}</th>
                  <th className="py-1 font-semibold">{policies.b.name}</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {(
                  [
                    ["1 回あたりの合格率 (延べ)", (s: SimStats) => fmtPct(s.perAttemptPass, 1)],
                    ["延べ受検回数", (s: SimStats) => `${fmt(s.attempts, 0)} 回`],
                    ["試験官の時間 (いまの試験 1 回ずつ = 100)", (s: SimStats) => fmt(s.examinerTime, 0)],
                    ["合格した人", (s: SimStats) => `${fmt(s.passed, 0)} 人`],
                    ["試験で免許を失った人", (s: SimStats) => `${fmt(s.lost, 1)} 人`],
                    ["サポカー限定になった人", (s: SimStats) => `${fmt(s.limited, 1)} 人`],
                    ["2 年間の人身事故 (全員)", (s: SimStats) => `${fmt(s.crashes, 2)} 件`],
                    [
                      `合格者の事故 (10 万人・2 年。違反歴なしは約 ${REFERENCE_PER_100K})`,
                      (s: SimStats) => `${fmt(s.passerPer100k, 0)} 件`,
                    ],
                    ["試験で止めた事故 (期待値)", (s: SimStats) => `${fmt(s.prevented, 2)} 件`],
                    ["事故 1 件を止めるのに免許を失う人", (s: SimStats) => (s.lost > 0 ? `${fmt(s.lostPerPrevented, 0)} 人` : "–")],
                    ["免許を失った人のうち、違反歴なしの平均より安全な人", (s: SimStats) => (s.lost > 0 ? fmtPct(s.safeLostShare) : "–")],
                    ["車がないと暮らせない地域で足を失った人", (s: SimStats) => `${fmt(s.strandedRural, 1)} 人`],
                  ] as const
                ).map(([label, f]) => (
                  <tr key={label} className="border-t border-border">
                    <td className="py-1 pr-3 font-sans text-xs">{label}</td>
                    <td className="py-1 pr-3">{f(agg.a.stats)}</td>
                    <td className="py-1">{f(agg.b.stats)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 合格点を変えて比べる */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold">合格点を 50〜90 点に変えると、どこまで止められるか</h3>
            <p className="text-xs text-muted">
              左右の試験それぞれで合格点を 10 点ずつ変え、3 万人で回します。右へ行くほど免許を失う人が増え、上へ行くほど事故を止めています。
              点線より上にあるほど、少ない人数で多くの事故を止めている試験です。
            </p>
          </div>
          <button
            type="button"
            onClick={runSweep}
            disabled={sweepBusy}
            className="rounded-lg border border-border px-3 py-1.5 text-sm hover:border-accent disabled:opacity-50"
          >
            {sweepBusy ? "計算中…" : sweep ? "もう一度計算" : "合格点を変えて比べる"}
          </button>
        </div>
        {sweep && (
          <div className="mt-3">
            <SweepChart series={sweep} currentMark={params.passMark} />
          </div>
        )}
      </div>
    </section>
  );
}

function Legend() {
  const items: { color: string; label: string; shape: "dot" | "ring" | "x" }[] = [
    { color: "var(--muted)", label: "受検前", shape: "dot" },
    { color: "var(--series-3)", label: "合格して運転を続ける", shape: "dot" },
    { color: "var(--series-4)", label: "落ちて受け直し待ち (運転は続く)", shape: "dot" },
    { color: "var(--muted)", label: "免許を失った / 受けずに返した", shape: "x" },
    { color: "var(--series-7)", label: "サポカー限定", shape: "ring" },
    { color: "var(--series-8)", label: "人身事故を起こした", shape: "dot" },
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="凡例">
      {items.map((it) => (
        <li key={it.label} className="inline-flex items-center gap-1.5">
          {it.shape === "x" ? (
            <span aria-hidden style={{ color: it.color }}>
              ×
            </span>
          ) : (
            <span
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={it.shape === "ring" ? { border: `1.5px solid ${it.color}` } : { background: it.color }}
              aria-hidden
            />
          )}
          {it.label}
        </li>
      ))}
      <li>点 1 つ = 1 人。横は直近の試験の点数、縦は本当の事故の起こしやすさ (対数)</li>
    </ul>
  );
}
