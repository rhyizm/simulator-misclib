"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  POLICIES,
  aggregate,
  comparePolicies,
  createSim,
  getPolicy,
  getStats,
  isFinished,
  step,
  type AggregateStats,
  type LogItem,
  type PolicyCompareRow,
  type PolicyId,
  type SimParams,
  type SimState,
  type SimStats,
} from "./model";
import { getScenario, scenarios } from "./scenarios";
import { CANVAS_H, CANVAS_W, renderSim, type RenderTheme } from "./render";
import { TimeChart, type ChartSeries, type Metric } from "./TimeChart";
import { PolicyChart } from "./PolicyChart";

type Side = "left" | "right";
type Speed = 1 | 3 | 10;

const SIDE_COLOR: Record<Side, string> = { left: "var(--series-1)", right: "var(--series-2)" };
/** ×1 のとき 1 秒に進む月数 */
const MONTHS_PER_SEC = 1.5;

function readTheme(el: HTMLElement): RenderTheme {
  const cs = getComputedStyle(el);
  const v = (name: string) => cs.getPropertyValue(name).trim();
  return {
    bg: v("--card"),
    fg: v("--foreground"),
    muted: v("--muted"),
    border: v("--border"),
    grid: v("--grid"),
    door: v("--series-1"),
    cheap: v("--series-3"),
    fall: v("--series-4"),
    contact: v("--series-8"),
  };
}

function fmtLogTime(t: number): string {
  const fy = 2027 + Math.floor(t / 12);
  const mo = ((Math.floor(t) % 12) + 3) % 12 + 1;
  return `${fy}年度 ${mo}月`;
}

export function PlatformDoorSim() {
  const [scenarioId, setScenarioId] = useState(scenarios[0].id);
  const [policies, setPolicies] = useState<Record<Side, PolicyId>>({
    left: scenarios[0].left,
    right: scenarios[0].right,
  });
  const [speed, setSpeed] = useState<Speed>(3);
  const [playing, setPlaying] = useState(false);
  const [autoStarted, setAutoStarted] = useState(false);
  const [seedOffset, setSeedOffset] = useState(0);
  const [budget, setBudget] = useState<number | null>(null);
  const [passShare, setPassShare] = useState<number | null>(null);
  const [reinforce, setReinforce] = useState<number | null>(null);
  const [metric, setMetric] = useState<Metric>("expDeaths");
  const [stats, setStats] = useState<Record<Side, SimStats> | null>(null);
  const [logs, setLogs] = useState<Record<Side, LogItem[]>>({ left: [], right: [] });
  const [chartSeries, setChartSeries] = useState<ChartSeries[]>([]);
  const [agg, setAgg] = useState<Record<Side, AggregateStats> | null>(null);
  const [aggBusy, setAggBusy] = useState(false);
  const [compare, setCompare] = useState<PolicyCompareRow[] | null>(null);
  const [compareBusy, setCompareBusy] = useState(false);

  const scenario = getScenario(scenarioId);
  const params = useMemo<SimParams>(() => {
    const b = scenario.params;
    return {
      ...b,
      seed: b.seed + seedOffset,
      budget: budget ?? b.budget,
      passShare: passShare ?? b.passShare,
      reinforceShare: reinforce ?? b.reinforceShare,
    };
  }, [scenario, seedOffset, budget, passShare, reinforce]);
  const months = params.years * 12;

  const simsRef = useRef<Record<Side, SimState> | null>(null);
  const canvasRefs = useRef<Record<Side, HTMLCanvasElement | null>>({ left: null, right: null });
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);
  const accRef = useRef(0);
  const speedRef = useRef(speed);
  const themeRef = useRef<RenderTheme | null>(null);

  const label = useCallback((side: Side) => getPolicy(policies[side]).label, [policies]);

  const draw = useCallback(() => {
    const sims = simsRef.current;
    if (!sims) return;
    for (const side of ["left", "right"] as const) {
      const canvas = canvasRefs.current[side];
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
      renderSim(ctx, sims[side], themeRef.current);
    }
  }, []);

  const publish = useCallback(() => {
    const sims = simsRef.current;
    if (!sims) return;
    setStats({ left: getStats(sims.left), right: getStats(sims.right) });
    setLogs({ left: sims.left.log.slice(-4).reverse(), right: sims.right.log.slice(-4).reverse() });
    setChartSeries([
      { name: `左: ${getPolicy(sims.left.policy).label}`, color: SIDE_COLOR.left, points: sims.left.series.slice() },
      { name: `右: ${getPolicy(sims.right.policy).label}`, color: SIDE_COLOR.right, points: sims.right.series.slice() },
    ]);
  }, []);

  const reset = useCallback(() => {
    simsRef.current = {
      left: createSim(params, policies.left),
      right: createSim(params, policies.right),
    };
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
      publish();
    });
    return () => cancelAnimationFrame(id);
  }, [reset, publish]);

  // 路線網の条件が変わったら方針の比較も消す
  useEffect(() => {
    const id = requestAnimationFrame(() => setCompare(null));
    return () => cancelAnimationFrame(id);
  }, [params]);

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

  // アニメーションループ (1 か月ずつ進めるが、描画は毎フレーム)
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
      accRef.current += real * speedRef.current * MONTHS_PER_SEC;
      let n = 0;
      while (accRef.current >= 1 && n < 24) {
        step(sims.left);
        step(sims.right);
        accRef.current -= 1;
        n++;
      }
      if (n > 0) draw();
      if (ts - lastPublish > 150) {
        lastPublish = ts;
        publish();
      }
      if (isFinished(sims.left) && isFinished(sims.right)) {
        draw();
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

  const finished = stats ? stats.left.month >= months : false;

  const runAggregate = () => {
    setAggBusy(true);
    setTimeout(() => {
      setAgg({ left: aggregate(params, policies.left, 100), right: aggregate(params, policies.right, 100) });
      setAggBusy(false);
    }, 20);
  };

  const runCompare = () => {
    setCompareBusy(true);
    setTimeout(() => {
      setCompare(comparePolicies(params, 30));
      setCompareBusy(false);
    }, 20);
  };

  const btn = (active: boolean) =>
    `rounded-md border px-2 py-1 ${active ? "border-accent bg-accent-soft" : "border-border text-muted hover:text-foreground"}`;

  return (
    <section className="space-y-4" aria-label="ホームドアの整備順のシミュレーション">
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
                setPolicies({ left: sc.left, right: sc.right });
                setBudget(null);
                setPassShare(null);
                setReinforce(null);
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
            title="乱数の種を変えて、別の路線網と別の 10 年を試す"
          >
            別の乱数で
          </button>
          <div className="ml-auto flex items-center gap-1 text-xs" role="group" aria-label="再生速度">
            <span className="text-muted">速度</span>
            {([1, 3, 10] as const).map((sp) => (
              <button key={sp} type="button" aria-pressed={speed === sp} onClick={() => setSpeed(sp)} className={btn(speed === sp)}>
                ×{sp}
              </button>
            ))}
          </div>
        </div>

        <label className="mt-4 flex flex-col gap-1">
          <span className="text-sm">
            ホームドアの予算 <strong className="font-mono">年 {params.budget} 億円</strong>
            <span className="ml-1 text-xs text-muted">(1 番線あたり平均 3〜4 億円)</span>
          </span>
          <input
            type="range"
            min={5}
            max={80}
            step={5}
            value={params.budget}
            onChange={(e) => setBudget(Number(e.target.value))}
          />
        </label>

        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-muted hover:text-foreground">詳細設定</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">急行・特急が通過する駅の割合 (目安) {Math.round(params.passShare * 100)}%</span>
              <input
                type="range"
                min={0}
                max={0.6}
                step={0.05}
                value={params.passShare}
                onChange={(e) => setPassShare(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">ホームの補強が要る駅 (工事費 +4 億円) {Math.round(params.reinforceShare * 100)}%</span>
              <input
                type="range"
                min={0}
                max={0.8}
                step={0.05}
                value={params.reinforceShare}
                onChange={(e) => setReinforce(Number(e.target.value))}
              />
            </label>
          </div>
        </details>
      </div>

      {/* 2 つの世界 */}
      <div className="grid gap-4 md:grid-cols-2">
        {(["left", "right"] as const).map((side) => {
          const st = stats?.[side];
          const pol = getPolicy(policies[side]);
          return (
            <div key={side} className="rounded-xl border border-border bg-card p-4">
              <div className="flex items-baseline gap-2">
                <span className="inline-block h-3 w-3 rounded-sm" style={{ background: SIDE_COLOR[side] }} aria-hidden />
                <h3 className="text-base font-bold">
                  {side === "left" ? "左" : "右"}: {pol.label}
                </h3>
              </div>
              <div className="mt-2 flex flex-wrap gap-1 text-xs" role="group" aria-label={`${side === "left" ? "左" : "右"}の方針`}>
                {POLICIES.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={policies[side] === p.id}
                    onClick={() => {
                      setPolicies((cur) => ({ ...cur, [side]: p.id }));
                      setPlaying(true);
                    }}
                    className={btn(policies[side] === p.id)}
                  >
                    {p.short}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted">{pol.description}</p>
              <canvas
                ref={(el) => {
                  canvasRefs.current[side] = el;
                }}
                className="mx-auto mt-2 block h-auto w-full max-w-[340px]"
                style={{ aspectRatio: `${CANVAS_W} / ${CANVAS_H}` }}
                role="img"
                aria-label={`${pol.label}で整備した路線網の様子`}
              />
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
                <Stat label="ホームドア" value={st ? `${st.doors} 番線` : "–"} hint={st ? `/ ${st.total}` : undefined} />
                <Stat label="利用者のカバー率" value={st ? `${Math.round(st.coverage * 100)}%` : "–"} />
                <Stat label="使った予算" value={st ? `${Math.round(st.spent)} 億円` : "–"} />
                <Stat label="転落・突き落とし" value={st ? `${st.falls} 件` : "–"} />
                <Stat label="列車との接触" value={st ? `${st.contacts} 件` : "–"} />
                <Stat label="亡くなった人" value={st ? `${st.deaths} 人` : "–"} />
                <Stat label="死亡の見込み" value={st ? `${st.expDeaths.toFixed(2)}` : "–"} hint="人/年" />
                <Stat label="ドアが防いだ転落" value={st ? `${st.prevented} 件` : "–"} />
              </dl>
              <ul className="mt-3 min-h-[4.5rem] space-y-0.5 text-xs text-muted" aria-label="最近の出来事" aria-live="off">
                {logs[side].map((l, i) => (
                  <li key={`${l.t}-${i}`} className={l.kind === "death" ? "text-[var(--series-8)]" : undefined}>
                    <span className="font-mono">{fmtLogTime(l.t)}</span> {l.text}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      <Legend />

      {chartSeries.length > 0 && <TimeChart series={chartSeries} months={months} metric={metric} onMetricChange={setMetric} />}

      {/* 100 回試行 */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold">乱数を変えて 100 回ずつ回した平均</h3>
            <p className="text-xs text-muted">
              亡くなる人の数は 1 回ごとの当たり外れが大きいので、路線網ごと作り直して 100 回試行し、平均を取ります。
            </p>
          </div>
          <button
            type="button"
            onClick={runAggregate}
            disabled={aggBusy}
            className="rounded-lg border border-border px-3 py-1.5 text-sm hover:border-accent disabled:opacity-50"
          >
            {aggBusy ? "計算中…" : agg ? "もう一度計算" : "100 回試行する"}
          </button>
        </div>
        {agg && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="py-1 pr-3 font-semibold">10 年間で</th>
                  <th className="py-1 pr-3 font-semibold">左: {label("left")}</th>
                  <th className="py-1 pr-3 font-semibold">右: {label("right")}</th>
                  <th className="py-1 font-semibold">右 − 左</th>
                </tr>
              </thead>
              <tbody>
                <AggRow label="ホームドアのある番線" a={agg.left.doors} b={agg.right.doors} unit="番線" better="high" digits={0} />
                <AggRow label="利用者のカバー率" a={agg.left.coverage * 100} b={agg.right.coverage * 100} unit="%" better="high" digits={0} />
                <AggRow label="転落・突き落とし" a={agg.left.falls} b={agg.right.falls} unit="件" better="low" digits={0} />
                <AggRow label="列車との接触" a={agg.left.contacts} b={agg.right.contacts} unit="件" better="low" digits={1} />
                <AggRow label="亡くなった人" a={agg.left.deaths} b={agg.right.deaths} unit="人" better="low" digits={1} />
                <AggRow label="10 年後の死亡の見込み" a={agg.left.expDeathsEnd} b={agg.right.expDeathsEnd} unit="人/年" better="low" digits={2} />
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 方針の比較 */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold">番線の数で測るか、命で測るか</h3>
            <p className="text-xs text-muted">
              いまの条件 (予算・路線網) のまま 5 つの方針を 30 回ずつ回し、10 年後の番線の数と、何もしない場合より減った死亡の期待値を並べます。
            </p>
          </div>
          <button
            type="button"
            onClick={runCompare}
            disabled={compareBusy}
            className="rounded-lg border border-border px-3 py-1.5 text-sm hover:border-accent disabled:opacity-50"
          >
            {compareBusy ? "計算中…" : compare ? "もう一度計算" : "5 つの方針を比べる"}
          </button>
        </div>
        {compare && (
          <div className="mt-3">
            <PolicyChart rows={compare} total={stats?.left.total ?? params.lines * params.stationsPerLine * 2} />
          </div>
        )}
      </div>
    </section>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-mono font-semibold">
        {value}
        {hint && <span className="ml-1 text-xs font-normal text-muted">{hint}</span>}
      </dd>
    </div>
  );
}

function AggRow({
  label,
  a,
  b,
  unit,
  better,
  digits,
}: {
  label: string;
  a: number;
  b: number;
  unit: string;
  better: "high" | "low";
  digits: number;
}) {
  const diff = b - a;
  const eps = Math.pow(10, -digits) / 2;
  const same = Math.abs(diff) < eps || (a > 0 && Math.abs(diff / a) < 0.01);
  const bWins = better === "high" ? diff > 0 : diff < 0;
  return (
    <tr className="border-t border-border">
      <td className="py-1 pr-3">{label}</td>
      <td className="py-1 pr-3 font-mono">
        {a.toFixed(digits)} {unit}
      </td>
      <td className="py-1 pr-3 font-mono">
        {b.toFixed(digits)} {unit}
      </td>
      <td className="py-1 font-mono text-muted">
        {same ? "ほぼ同じ" : `${diff > 0 ? "+" : ""}${diff.toFixed(digits)} ${unit}（${bWins ? "右" : "左"}が有利）`}
      </td>
    </tr>
  );
}

function Legend() {
  const items: { label: string; node: ReactNode }[] = [
    { label: "ホームドアのある番線", node: <span className="inline-block h-3 w-3 rounded-[2px]" style={{ background: "var(--series-1)" }} /> },
    { label: "工事中", node: <span className="inline-block h-3 w-3 rounded-[2px] border border-dashed" style={{ borderColor: "var(--series-1)" }} /> },
    { label: "まだない番線", node: <span className="inline-block h-3 w-3 rounded-[2px] border border-border" /> },
    { label: "安い対策 (検知マットなど)", node: <span className="inline-block h-2 w-2 rounded-full" style={{ background: "var(--series-3)" }} /> },
    { label: "転落", node: <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: "var(--series-4)" }} /> },
    { label: "赤い輪 = 列車と接触、× = 死亡", node: <span className="inline-block h-3 w-3 rounded-full border-2" style={{ borderColor: "var(--series-8)" }} /> },
    { label: "= 急行が通過する駅、下の棒 = 利用者の多さ", node: <span className="text-foreground">▸</span> },
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="凡例">
      {items.map((it) => (
        <li key={it.label} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="inline-flex items-center">
            {it.node}
          </span>
          {it.label}
        </li>
      ))}
    </ul>
  );
}
