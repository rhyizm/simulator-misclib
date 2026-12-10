"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CURRENT_THIRD_TOTAL,
  DT,
  YEARS,
  aggregate,
  createSim,
  getStats,
  isFinished,
  step,
  type AggregateStats,
  type Policy,
  type SimState,
  type SimStats,
  type SimParams,
} from "./model";
import { POLICIES, POLICY_IDS, getScenario, scenarios, type PolicyId } from "./scenarios";
import { CANVAS_H, CANVAS_W, fmtOku, renderSim, type RenderTheme } from "./render";
import { TimeChart, type ChartSeries, type Metric } from "./TimeChart";

type World = "a" | "b";
/** 1 秒あたりに進む年数 */
type Speed = 1 | 2 | 5;

const WORLD_COLOR: Record<World, string> = { a: "var(--series-1)", b: "var(--series-2)" };

function readTheme(el: HTMLElement): RenderTheme {
  const cs = getComputedStyle(el);
  const v = (name: string) => cs.getPropertyValue(name).trim();
  return {
    bg: v("--card"),
    fg: v("--foreground"),
    muted: v("--muted"),
    border: v("--border"),
    grid: v("--grid"),
    normal: v("--muted"),
    anyway: v("--series-4"),
    extra: v("--series-3"),
  };
}

function fmtPct(v: number, digits = 0): string {
  if (!Number.isFinite(v)) return "–";
  return `${(v * 100).toFixed(digits)}%`;
}

function fmtMan(v: number): string {
  if (!Number.isFinite(v)) return "増えていない";
  if (v >= 10000) return `${(v / 10000).toFixed(2)} 億円`;
  return `${Math.round(v).toLocaleString("ja-JP")} 万円`;
}

function fmtAge(v: number): string {
  return Number.isFinite(v) ? `${v.toFixed(1)} 歳` : "–";
}

function describePolicy(p: Policy, allAmount: number): string {
  const extra = 1000 - CURRENT_THIRD_TOTAL;
  switch (p.kind) {
    case "none":
      return `第 3 子の児童手当は月 3 万円、18 歳までで約 ${CURRENT_THIRD_TOTAL} 万円 (比べるための基準)`;
    case "lump3":
      return "いまの手当に加えて、第 3 子以降が生まれたときに 1,000 万円を一度に渡す (見出しどおりに読んだ形)";
    case "topup3":
      return `第 3 子の手当の総額を 1,000 万円に引き上げる (上乗せは ${extra} 万円、18 年に分けて払う。自民党の Q&A の説明に近い形)`;
    case "young3":
      return `第 3 子の上乗せを親の年齢で変える。24 歳以下で産めば ${extra} 万円 (総額 1,000 万円)、35 歳以上はなし (提言の特区案に近い形)`;
    case "all":
      return `「第 3 子以降に 1,000 万円」と同じ予算を、第 1 子から全員に同じ額 (1 人 ${allAmount > 0 ? Math.round(allAmount) : "…"} 万円) で渡す`;
  }
}

export function ThirdChildSim() {
  const [scenarioId, setScenarioId] = useState(scenarios[0].id);
  const [speed, setSpeed] = useState<Speed>(2);
  const [playing, setPlaying] = useState(false);
  const [autoStarted, setAutoStarted] = useState(false);
  const [seedOffset, setSeedOffset] = useState(0);
  const [policyIds, setPolicyIds] = useState<Record<World, PolicyId> | null>(null);
  const [quantum, setQuantum] = useState<number | null>(null);
  const [tempo, setTempo] = useState<number | null>(null);
  const [marriage, setMarriage] = useState<number | null>(null);
  const [metric, setMetric] = useState<Metric>("births");
  const [stats, setStats] = useState<Record<World, SimStats> | null>(null);
  const [chartSeries, setChartSeries] = useState<ChartSeries[]>([]);
  const [agg, setAgg] = useState<Record<World, AggregateStats> | null>(null);
  const [aggBusy, setAggBusy] = useState(false);

  const scenario = getScenario(scenarioId);
  const params = useMemo<SimParams>(() => {
    const base = scenario.params;
    return {
      ...base,
      seed: base.seed + seedOffset,
      quantum: quantum ?? base.quantum,
      tempo: tempo ?? base.tempo,
      marriage: marriage ?? base.marriage,
    };
  }, [scenario, seedOffset, quantum, tempo, marriage]);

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

  /** シミュレーションを作り直して描画する (React の state は触らない) */
  const reset = useCallback(() => {
    simsRef.current = { a: createSim(params, policies.a), b: createSim(params, policies.b) };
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
      if (ts - lastPublish > 150) {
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

  const finished = stats ? stats.a.t >= YEARS - 1e-9 : false;

  const runAggregate = () => {
    setAggBusy(true);
    setTimeout(() => {
      const runs = 100;
      setAgg({ a: aggregate(params, policies.a, runs), b: aggregate(params, policies.b, runs) });
      setAggBusy(false);
    }, 20);
  };

  const aggRows: [string, (a: AggregateStats) => string][] = [
    ["女性 1 人あたりの子どもの数", (a) => `${a.perWoman.toFixed(3)} 人 (いまの制度 ${a.basePerWoman.toFixed(3)})`],
    ["増えた子ども (女性 100 人あたり)", (a) => `${a.extra >= 0 ? "+" : ""}${a.extra.toFixed(1)} 人`],
    ["お金を受け取った出生 (100 人あたり)", (a) => `${a.paidBirths.toFixed(1)} 人`],
    ["そのうち、もともと生まれていた子", (a) => (a.paidBirths > 0 ? `${a.paidAnyway.toFixed(1)} 人 (${fmtPct(a.paidAnyway / a.paidBirths)})` : "–")],
    ["国が払ったお金 (100 人あたり)", (a) => fmtOku(a.cost)],
    ["増えた子 1 人あたりの費用", (a) => (a.cost > 0 ? fmtMan(a.costPerExtra) : "–")],
    ["第 3 子を産んだ平均年齢", (a) => `${fmtAge(a.thirdAge)} (いまの制度 ${fmtAge(a.baseThirdAge)})`],
    ["1 円も受け取らない女性", (a) => fmtPct(a.noPay)],
  ];

  return (
    <section className="space-y-4" aria-label="第 3 子以降への給付で子どもの数がどう変わるかのシミュレーション">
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
                setQuantum(null);
                setTempo(null);
                setMarriage(null);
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
            title="乱数の種を変えて、別の 400 人で試す"
          >
            別の 400 人で
          </button>
          <div className="ml-auto flex items-center gap-1 text-xs" role="group" aria-label="再生速度">
            <span className="text-muted">速度</span>
            {([1, 2, 5] as const).map((sp) => (
              <button
                key={sp}
                type="button"
                aria-pressed={speed === sp}
                onClick={() => setSpeed(sp)}
                className={`rounded-md border px-2 py-1 ${
                  speed === sp ? "border-accent bg-accent-soft" : "border-border text-muted hover:text-foreground"
                }`}
              >
                {sp} 年/秒
              </button>
            ))}
          </div>
        </div>

        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-muted hover:text-foreground">詳細設定</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 sm:col-span-2">
              <span className="text-xs text-muted">
                1,000 万円を示されたとき、「ここまで」と決めていた夫婦がもう 1 人にする割合 {fmtPct(params.quantum, 1)}
              </span>
              <input
                type="range"
                min={0}
                max={0.3}
                step={0.005}
                value={params.quantum}
                onChange={(e) => setQuantum(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">1,000 万円が出る子を授かる速さ +{fmtPct(params.tempo)} (早める効果)</span>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.05}
                value={params.tempo}
                onChange={(e) => setTempo(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">結婚の起こりやすさ いまの {fmtPct(params.marriage)}</span>
              <input
                type="range"
                min={0.5}
                max={1.3}
                step={0.05}
                value={params.marriage}
                onChange={(e) => setMarriage(Number(e.target.value))}
              />
            </label>
          </div>
          <p className="mt-2 text-xs text-muted">
            どれも確かな値はわかっていない数字です。とくに「もう 1 人にする割合」は研究によって大きく違うので、0〜30% の範囲で動かして結論が変わるかを確かめてください。
          </p>
        </details>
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
                  {w === "a" ? "左" : "右"}の世界の方針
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
              <p className="mt-1 text-xs text-muted">{describePolicy(policy, st?.allAmount ?? 0)}。</p>
              <canvas
                ref={(el) => {
                  canvasRefs.current[w] = el;
                }}
                className="mx-auto mt-2 block h-auto w-full max-w-[420px]"
                style={{ aspectRatio: `${CANVAS_W} / ${CANVAS_H}` }}
                role="img"
                aria-label={`${policy.name}の世界で、400 人の女性と生まれた子ども`}
              />
              <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-3 gap-y-0.5 text-sm">
                <dt className="text-xs text-muted">生まれた子ども</dt>
                <dd className="text-right font-mono font-semibold">{st ? `${st.births} 人` : "–"}</dd>
                <dt className="text-xs text-muted">いまの制度と比べて増えた子ども</dt>
                <dd className="text-right font-mono font-semibold">{st ? `${st.extra >= 0 ? "+" : ""}${st.extra} 人` : "–"}</dd>
                <dt className="text-xs text-muted">お金を受け取った出生</dt>
                <dd className="text-right font-mono font-semibold">{st ? `${st.paidBirths} 人` : "–"}</dd>
                <dt className="text-xs text-muted">そのうち、いまの制度でも生まれていた子</dt>
                <dd className="text-right font-mono font-semibold">
                  {st && st.paidBirths > 0 ? `${st.paidAnyway} 人 (${fmtPct(st.paidAnyway / st.paidBirths)})` : "–"}
                </dd>
                <dt className="text-xs text-muted">国が払ったお金</dt>
                <dd className="text-right font-mono font-semibold">{st ? fmtOku(st.cost) : "–"}</dd>
                <dt className="text-xs text-muted">増えた子 1 人あたりの費用</dt>
                <dd className="text-right font-mono font-semibold">{st && st.cost > 0 ? fmtMan(st.costPerExtra) : "–"}</dd>
                <dt className="text-xs text-muted">結婚していない女性</dt>
                <dd className="text-right font-mono font-semibold">{st ? fmtPct(st.unmarried) : "–"}</dd>
                <dt className="text-xs text-muted">1 円も受け取っていない女性</dt>
                <dd className="text-right font-mono font-semibold">{st ? fmtPct(st.noPay) : "–"}</dd>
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
            <h3 className="text-base font-bold">別の 400 人で 100 回、45 歳まで回した平均</h3>
            <p className="text-xs text-muted">
              誰が結婚し、何人ほしいかは乱数で変わるので、400 人を 100 回つくりなおして 25 年分を回し、女性 100 人あたりに直して平均します。
            </p>
          </div>
          <button
            type="button"
            onClick={runAggregate}
            disabled={aggBusy}
            className="rounded-lg border border-border px-3 py-1.5 text-sm hover:border-accent disabled:opacity-50"
          >
            {aggBusy ? "計算中…" : agg ? "もう一度計算" : "100 回試す"}
          </button>
        </div>
        {agg && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="py-1 pr-3 font-semibold">指標</th>
                  <th className="py-1 pr-3 font-semibold">{policies.a.name}</th>
                  <th className="py-1 font-semibold">{policies.b.name}</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {aggRows.map(([label, f]) => (
                  <tr key={label} className="border-t border-border">
                    <td className="py-1 pr-3 font-sans">{label}</td>
                    <td className="py-1 pr-3">{f(agg.a)}</td>
                    <td className="py-1">{f(agg.b)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

function Legend() {
  const items: { color: string; label: string }[] = [
    { color: "var(--muted)", label: "お金の出ない子" },
    { color: "var(--series-4)", label: "お金を払ったが、いまの制度でも生まれていた子" },
    { color: "var(--series-3)", label: "方針で増えた子 (いまの制度ではまだ生まれていない)" },
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="凡例">
      {items.map((it) => (
        <li key={it.label} className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: it.color }} aria-hidden />
          {it.label}
        </li>
      ))}
      <li>1 マス = 1 人の女性。枠は結婚している人、小さな点だけのマスはまだ結婚していない人</li>
    </ul>
  );
}
