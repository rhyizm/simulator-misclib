"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  HORIZON_MIN,
  POLICIES,
  aggregate,
  createSim,
  dayStats,
  fmtDateTime,
  getPolicy,
  getStats,
  isFinished,
  step,
  type AggregateStats,
  type PolicyId,
  type SimParams,
  type SimState,
  type SimStats,
} from "./model";
import { getScenario, scenarios } from "./scenarios";
import { CANVAS_H, CANVAS_W, renderSim, type RenderTheme } from "./render";
import { TimeChart, type ChartSeries, type Metric } from "./TimeChart";
import { DayChart, type DaySeries } from "./DayChart";

type World = "a" | "b";
/** 実時間 1 秒あたりに進める分 */
type Speed = 60 | 120 | 300;

const WORLD_COLOR: Record<World, string> = { a: "var(--series-1)", b: "var(--series-2)" };
const AGG_RUNS = 30;

function readTheme(el: HTMLElement): RenderTheme {
  const cs = getComputedStyle(el);
  const v = (name: string) => cs.getPropertyValue(name).trim();
  return {
    bg: v("--card"),
    fg: v("--foreground"),
    muted: v("--muted"),
    border: v("--border"),
    grid: v("--grid"),
    jam: v("--series-8"),
    time: v("--series-4"),
    day: v("--series-3"),
    cheap: v("--series-1"),
    dear: v("--series-8"),
    capacity: v("--foreground"),
  };
}

function fmtMin(m: number): string {
  if (!Number.isFinite(m)) return "–";
  if (m < 1) return "0 分";
  if (m < 120) return `${m.toFixed(0)} 分`;
  return `${(m / 60).toFixed(1)} 時間`;
}

function fmtYen(v: number): string {
  return `${Math.round(v).toLocaleString()} 円`;
}

function fmtMan(v: number, unit: string): string {
  return `${(v / 10000).toFixed(1)} 万${unit}`;
}

export function HolidayTollSim() {
  const [scenarioId, setScenarioId] = useState(scenarios[0].id);
  const [speed, setSpeed] = useState<Speed>(120);
  const [playing, setPlaying] = useState(false);
  const [autoStarted, setAutoStarted] = useState(false);
  const [seedOffset, setSeedOffset] = useState(0);
  const [policyIds, setPolicyIds] = useState<Record<World, PolicyId>>({ a: "discount", b: "flat" });
  const [responsiveShare, setResponsiveShare] = useState(0.6);
  const [baseToll, setBaseToll] = useState(8000);
  const [demandScale, setDemandScale] = useState(1);
  const [metric, setMetric] = useState<Metric>("queueKm");
  const [stats, setStats] = useState<Record<World, SimStats> | null>(null);
  const [chartSeries, setChartSeries] = useState<ChartSeries[]>([]);
  const [daySeries, setDaySeries] = useState<DaySeries[]>([]);
  const [agg, setAgg] = useState<Record<World, AggregateStats> | null>(null);
  const [aggBusy, setAggBusy] = useState(false);

  const scenario = getScenario(scenarioId);
  const params = useMemo<SimParams>(
    () => ({
      ...scenario.params,
      seed: scenario.params.seed + seedOffset,
      responsiveShare,
      baseToll,
      totalCars: Math.round(scenario.params.totalCars * demandScale),
    }),
    [scenario, seedOffset, responsiveShare, baseToll, demandScale],
  );
  const policies = useMemo(() => ({ a: getPolicy(policyIds.a), b: getPolicy(policyIds.b) }), [policyIds]);

  const simsRef = useRef<Record<World, SimState> | null>(null);
  const canvasRefs = useRef<Record<World, HTMLCanvasElement | null>>({ a: null, b: null });
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);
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
      { name: `左: ${sims.a.policy.name}`, color: WORLD_COLOR.a, points: sims.a.series.slice() },
      { name: `右: ${sims.b.policy.name}`, color: WORLD_COLOR.b, points: sims.b.series.slice() },
    ]);
  }, []);

  const rewind = useCallback(() => {
    const sims = simsRef.current;
    if (!sims) return;
    for (const s of [sims.a, sims.b]) {
      s.t = 0;
      s.series = [{ t: 0, queueKm: 0, waitMin: 0 }];
    }
    lastTsRef.current = null;
    draw();
  }, [draw]);

  // 条件が変わったら、2 つの世界の 4 日間を計算し直す (世帯が日と時刻を選ぶところまで)
  useEffect(() => {
    const sims = { a: createSim(params, policies.a), b: createSim(params, policies.b) };
    simsRef.current = sims;
    lastTsRef.current = null;
    draw();
    const id = requestAnimationFrame(() => {
      setAgg(null);
      setDaySeries([
        { name: `左: ${sims.a.policy.name}`, color: WORLD_COLOR.a, days: dayStats(sims.a) },
        { name: `右: ${sims.b.policy.name}`, color: WORLD_COLOR.b, days: dayStats(sims.b) },
      ]);
      publish();
    });
    return () => cancelAnimationFrame(id);
  }, [params, policies, draw, publish]);

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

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
      const dt = real * speedRef.current;
      step(sims.a, dt);
      step(sims.b, dt);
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

  const finished = stats ? stats.a.t >= HORIZON_MIN : false;

  const runAggregate = () => {
    setAggBusy(true);
    setTimeout(() => {
      setAgg({ a: aggregate(params, policies.a, AGG_RUNS), b: aggregate(params, policies.b, AGG_RUNS) });
      setAggBusy(false);
    }, 20);
  };

  return (
    <section className="space-y-4" aria-label="年末年始の高速道路料金と U ターンラッシュのシミュレーション">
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
                rewind();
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
              rewind();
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
            title="乱数の種を変えて、別の世帯の組み合わせで試す"
          >
            別の年で
          </button>
          <div className="ml-auto flex items-center gap-1 text-xs" role="group" aria-label="再生速度">
            <span className="text-muted">速度</span>
            {([60, 120, 300] as const).map((sp) => (
              <button
                key={sp}
                type="button"
                aria-pressed={speed === sp}
                onClick={() => setSpeed(sp)}
                className={`rounded-md border px-2 py-1 ${
                  speed === sp ? "border-accent bg-accent-soft" : "border-border text-muted hover:text-foreground"
                }`}
              >
                1 秒 {sp / 60} 時間
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 text-xs">
          <span className="font-mono text-muted">
            {stats ? fmtDateTime(Math.min(stats.a.t, HORIZON_MIN - 1)) : "1/1 0:00"} / 1/5 6:00
          </span>
        </div>

        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-muted hover:text-foreground">詳細設定</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">
                渋滞予測を見て日や時刻を選び直す人 {Math.round(responsiveShare * 100)}%
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={responsiveShare}
                onChange={(e) => setResponsiveShare(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">通常の料金 {baseToll.toLocaleString()} 円 (3 割引で {Math.round(baseToll * 0.7).toLocaleString()} 円)</span>
              <input
                type="range"
                min={3000}
                max={14000}
                step={1000}
                value={baseToll}
                onChange={(e) => setBaseToll(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">
                U ターンの台数 ×{demandScale.toFixed(2)}（{params.totalCars.toLocaleString()} 台）
              </span>
              <input
                type="range"
                min={0.85}
                max={1.1}
                step={0.05}
                value={demandScale}
                onChange={(e) => setDemandScale(Number(e.target.value))}
              />
            </label>
          </div>
        </details>
      </div>

      {/* 2 つの世界 */}
      <div className="grid gap-4 md:grid-cols-2">
        {(["a", "b"] as const).map((w) => {
          const st = stats?.[w];
          const pol = policies[w];
          return (
            <div key={w} className="rounded-xl border border-border bg-card p-4">
              <div className="flex items-baseline gap-2">
                <span className="inline-block h-3 w-3 rounded-sm" style={{ background: WORLD_COLOR[w] }} aria-hidden />
                <h3 className="text-base font-bold">
                  {w === "a" ? "左" : "右"}: {pol.name}
                </h3>
              </div>
              <div className="mt-2 flex flex-wrap gap-1 text-xs" role="group" aria-label="料金の決め方">
                {POLICIES.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={pol.id === opt.id}
                    onClick={() => {
                      setPolicyIds((cur) => ({ ...cur, [w]: opt.id }));
                      setPlaying(true);
                    }}
                    className={`rounded-md border px-2 py-1 ${
                      pol.id === opt.id ? "border-accent bg-accent-soft" : "border-border text-muted hover:text-foreground"
                    }`}
                  >
                    {opt.short}
                  </button>
                ))}
              </div>
              <p className="mt-1 min-h-[2.5em] text-xs text-muted">{pol.note}</p>
              <canvas
                ref={(el) => {
                  canvasRefs.current[w] = el;
                }}
                className="mx-auto mt-2 block h-auto w-full max-w-[420px]"
                style={{ aspectRatio: `${CANVAS_W} / ${CANVAS_H}` }}
                role="img"
                aria-label={`${pol.name}の世界の上り線の渋滞と、1 時間ごとに来た台数`}
              />
              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                <Stat label="通り抜けた車の平均の待ち" value={st ? fmtMin(st.avgWaitMin) : "–"} />
                <Stat label="いちばん長い渋滞" value={st ? `${st.maxQueueKm.toFixed(1)} km` : "–"} />
                <Stat label="10 km 以上の渋滞が続いた時間" value={st ? `${st.jam10Hours.toFixed(1)} 時間` : "–"} />
                <Stat label="待ちの合計 (台・時間)" value={st ? fmtMan(st.waitHours, "時間") : "–"} />
                <Stat label="帰る日をずらした車" value={st ? `${(st.dayShiftShare * 100).toFixed(1)}%` : "–"} />
                <Stat label="時刻を 2 時間以上ずらした車" value={st ? `${(st.timeShiftShare * 100).toFixed(1)}%` : "–"} />
                <Stat label="1 台が払った平均の料金" value={st ? fmtYen(st.avgToll) : "–"} />
                <Stat label="料金収入 (ここまで)" value={st ? `${(st.revenueM / 100).toFixed(2)} 億円` : "–"} />
              </dl>
            </div>
          );
        })}
      </div>

      <Legend />

      {chartSeries.length > 0 && <TimeChart series={chartSeries} metric={metric} onMetricChange={setMetric} />}

      {daySeries.length > 0 && (
        <div className="rounded-xl border border-border bg-card p-4">
          <DayChart series={daySeries} />
          <p className="mt-2 text-xs text-muted">
            どの日に帰るかは、走り出す前に決まっています。待ちは、その日の 0 時〜24 時に行列の最後尾に着いた車の分を数えています。
          </p>
        </div>
      )}

      {/* 統計 */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold">別の年を {AGG_RUNS} 回ぶん回した平均</h3>
            <p className="text-xs text-muted">
              帰りたい日や時刻、ずらす負担は世帯ごとにばらつきます。世帯を作り直して {AGG_RUNS} 回試し、平均を取ります。
            </p>
          </div>
          <button
            type="button"
            onClick={runAggregate}
            disabled={aggBusy}
            className="rounded-lg border border-border px-3 py-1.5 text-sm hover:border-accent disabled:opacity-50"
          >
            {aggBusy ? "計算中…" : agg ? "もう一度計算" : `${AGG_RUNS} 回試す`}
          </button>
        </div>
        {agg && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="py-1 pr-3 font-semibold">指標</th>
                  <th className="py-1 pr-3 font-semibold">左: {policies.a.name}</th>
                  <th className="py-1 font-semibold">右: {policies.b.name}</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                <AggRow label="平均の待ち" a={agg.a.avgWaitMin} b={agg.b.avgWaitMin} fmt={fmtMin} />
                <AggRow label="待ちの合計 (台・時間)" a={agg.a.waitHours} b={agg.b.waitHours} fmt={(v) => fmtMan(v, "時間")} />
                <AggRow label="いちばん長い渋滞" a={agg.a.maxQueueKm} b={agg.b.maxQueueKm} fmt={(v) => `${v.toFixed(1)} km`} />
                <AggRow label="10 km 以上の渋滞が続いた時間" a={agg.a.jam10Hours} b={agg.b.jam10Hours} fmt={(v) => `${v.toFixed(1)} 時間`} />
                <AggRow label="10 km 以上の渋滞の回数" a={agg.a.jams10} b={agg.b.jams10} fmt={(v) => `${v.toFixed(1)} 回`} />
                {[0, 1, 2, 3].map((d) => (
                  <AggRow
                    key={d}
                    label={`1/${d + 1} に帰った台数`}
                    a={agg.a.dayCars[d]}
                    b={agg.b.dayCars[d]}
                    fmt={(v) => `${Math.round(v).toLocaleString()} 台`}
                  />
                ))}
                <AggRow label="帰る日をずらした車" a={agg.a.dayShiftShare} b={agg.b.dayShiftShare} fmt={(v) => `${(v * 100).toFixed(1)}%`} />
                <AggRow
                  label="時刻を 2 時間以上ずらした車"
                  a={agg.a.timeShiftShare}
                  b={agg.b.timeShiftShare}
                  fmt={(v) => `${(v * 100).toFixed(1)}%`}
                />
                <AggRow label="予定をずらした負担 (1 台平均)" a={agg.a.avgScheduleCost} b={agg.b.avgScheduleCost} fmt={fmtYen} />
                <AggRow label="1 台が払った平均の料金" a={agg.a.avgToll} b={agg.b.avgToll} fmt={fmtYen} />
                <AggRow label="料金収入" a={agg.a.revenueM} b={agg.b.revenueM} fmt={(v) => `${(v / 100).toFixed(2)} 億円`} />
              </tbody>
            </table>
            <p className="mt-2 text-xs text-muted">
              「予定をずらした負担」は、帰りたかった日や時刻から動いたことを、世帯がお金に直すといくらに感じるか (モデルの中の値)。
              「10 km 以上の渋滞の回数」は、行列が 10 km を超えてから 5 km 未満に縮むまでを 1 回と数えています。
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col border-t border-border pt-1">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-mono font-semibold">{value}</dd>
    </div>
  );
}

function AggRow({ label, a, b, fmt }: { label: string; a: number; b: number; fmt: (v: number) => string }) {
  return (
    <tr className="border-t border-border">
      <td className="py-1 pr-3 font-sans">{label}</td>
      <td className="py-1 pr-3">{fmt(a)}</td>
      <td className="py-1">{fmt(b)}</td>
    </tr>
  );
}

function Legend() {
  const items: { color: string; label: string }[] = [
    { color: "var(--series-8)", label: "渋滞 (2 車線、1 台 8 m)" },
    { color: "var(--muted)", label: "希望どおりに帰る車" },
    { color: "var(--series-4)", label: "時刻を 2 時間以上ずらした車" },
    { color: "var(--series-3)", label: "帰る日をずらした車" },
    { color: "var(--foreground)", label: "点線 = 1 時間に通せる台数" },
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="凡例">
      {items.map((it) => (
        <li key={it.label} className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-sm" style={{ background: it.color }} aria-hidden />
          {it.label}
        </li>
      ))}
    </ul>
  );
}
