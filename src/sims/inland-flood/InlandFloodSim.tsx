"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DT_MIN,
  POLICIES,
  aggregate,
  createSim,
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

type Side = "left" | "right";
type Speed = 1 | 3 | 10;

const SIDE_COLOR: Record<Side, string> = { left: "var(--series-1)", right: "var(--series-2)" };
/** 速度 ×1 で 1 秒に進む分数 */
const MIN_PER_SEC = 2;

function readTheme(el: HTMLElement): RenderTheme {
  const cs = getComputedStyle(el);
  const v = (name: string) => cs.getPropertyValue(name).trim();
  return {
    bg: v("--card"),
    fg: v("--foreground"),
    muted: v("--muted"),
    border: v("--border"),
    grid: v("--grid"),
    water: v("--series-1"),
    walk: v("--series-3"),
    car: v("--series-2"),
    risky: v("--series-4"),
    apt: v("--series-7"),
    danger: v("--series-8"),
    shelter: v("--series-3"),
  };
}

function fmtClock(t: number): string {
  const m = Math.floor(t);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}

export function InlandFloodSim() {
  const [scenarioId, setScenarioId] = useState(scenarios[0].id);
  const [policies, setPolicies] = useState<Record<Side, PolicyId>>({
    left: scenarios[0].left,
    right: scenarios[0].right,
  });
  const [speed, setSpeed] = useState<Speed>(3);
  const [playing, setPlaying] = useState(false);
  const [autoStarted, setAutoStarted] = useState(false);
  const [seedOffset, setSeedOffset] = useState(0);
  const [carShare, setCarShare] = useState<number | null>(null);
  const [closeUnderpass, setCloseUnderpass] = useState<boolean | null>(null);
  const [drainCap, setDrainCap] = useState<number | null>(null);
  const [elderly, setElderly] = useState<number | null>(null);
  const [notice, setNotice] = useState<number | null>(null);
  const [metric, setMetric] = useState<Metric>("outside");
  const [stats, setStats] = useState<Record<Side, SimStats> | null>(null);
  const [chartSeries, setChartSeries] = useState<ChartSeries[]>([]);
  const [agg, setAgg] = useState<Record<Side, AggregateStats> | null>(null);
  const [aggBusy, setAggBusy] = useState(false);

  const scenario = getScenario(scenarioId);
  const params = useMemo<SimParams>(() => {
    const b = scenario.params;
    return {
      ...b,
      flood: { ...b.flood, drainCap: drainCap ?? b.flood.drainCap },
      seed: b.seed + seedOffset,
      carShare: carShare ?? b.carShare,
      closeUnderpass: closeUnderpass ?? b.closeUnderpass,
      elderlyShare: elderly ?? b.elderlyShare,
      noticeProb: notice ?? b.noticeProb,
    };
  }, [scenario, seedOffset, carShare, closeUnderpass, drainCap, elderly, notice]);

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
      accRef.current += real * speedRef.current * MIN_PER_SEC;
      let n = 0;
      while (accRef.current >= DT_MIN && n < 200) {
        if (!isFinished(sims.left)) step(sims.left);
        if (!isFinished(sims.right)) step(sims.right);
        accRef.current -= DT_MIN;
        n++;
      }
      draw();
      if (ts - lastPublish > 150) {
        lastPublish = ts;
        publish();
      }
      if (isFinished(sims.left) && isFinished(sims.right)) {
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

  const duration = params.flood.durationMin;
  const finished = stats ? stats.left.t >= duration - 1e-6 : false;

  const runAggregate = () => {
    setAggBusy(true);
    setTimeout(() => {
      setAgg({ left: aggregate(params, policies.left, 100), right: aggregate(params, policies.right, 100) });
      setAggBusy(false);
    }, 20);
  };

  const btn = (active: boolean) =>
    `rounded-md border px-2 py-1 ${active ? "border-accent bg-accent-soft" : "border-border text-muted hover:text-foreground"}`;

  return (
    <section className="space-y-4" aria-label="内水氾濫と避難のシミュレーション">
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
                setCarShare(null);
                setCloseUnderpass(null);
                setDrainCap(null);
                setElderly(null);
                setNotice(null);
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
            title="乱数の種を変えて、別の 1 回を試す"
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

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1">
            <span className="text-sm">
              避難所へ車で向かう世帯 <strong className="font-mono">{Math.round(params.carShare * 100)}%</strong>
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={params.carShare}
              onChange={(e) => setCarShare(Number(e.target.value))}
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={params.closeUnderpass}
              onChange={(e) => {
                setCloseUnderpass(e.target.checked);
                setPlaying(true);
              }}
            />
            冠水を感知したらアンダーパスを自動で通行止めにする
          </label>
        </div>

        <div className="mt-2 font-mono text-xs text-muted">
          経過 {stats ? fmtClock(stats.left.t) : "0:00"} / {fmtClock(duration)}
          <span className="ml-3">予測 {params.forecastAt} 分・避難指示 {params.warnAt} 分</span>
        </div>

        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-muted hover:text-foreground">詳細設定</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">下水道が流しきれる雨 {params.flood.drainCap} mm/時</span>
              <input
                type="range"
                min={30}
                max={100}
                step={5}
                value={params.flood.drainCap}
                onChange={(e) => setDrainCap(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">高齢者だけの世帯 {Math.round(params.elderlyShare * 100)}% (平屋はこの 2 倍)</span>
              <input
                type="range"
                min={0}
                max={0.45}
                step={0.01}
                value={params.elderlyShare}
                onChange={(e) => setElderly(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">冠水に気づいて引き返す運転手 {Math.round(params.noticeProb * 100)}%</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={params.noticeProb}
                onChange={(e) => setNotice(Number(e.target.value))}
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
                className="mx-auto mt-2 block h-auto w-full max-w-[440px]"
                style={{ aspectRatio: `${CANVAS_W} / ${CANVAS_H}` }}
                role="img"
                aria-label={`${pol.label}の町の様子`}
              />
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
                <Stat label="命を落とすおそれ" value={st ? `${st.risk.toFixed(2)} 人` : "–"} strong />
                <Stat label="うち家の中" value={st ? `${st.riskHome.toFixed(2)} 人` : "–"} />
                <Stat label="うち移動中" value={st ? `${(st.riskWalk + st.riskCar).toFixed(2)} 人` : "–"} />
                <Stat label="いま水の中を移動" value={st ? `${st.outside} 人` : "–"} />
                <Stat label="30 cm 以上を歩いた" value={st ? `${st.waded} 人` : "–"} />
                <Stat label="水につかった車" value={st ? `${st.stalledCars} 台` : "–"} hint="通り抜けを含む" />
                <Stat label="浸水した部屋に残った" value={st ? `${st.trappedHome} 人` : "–"} />
                <Stat label="動き出した人" value={st ? `${st.departed} 人` : "–"} />
                <Stat label="着いた人" value={st ? `${st.arrived} 人` : "–"} />
              </dl>
            </div>
          );
        })}
      </div>

      <Legend />

      {chartSeries.length > 0 && (
        <TimeChart
          series={chartSeries}
          durationMin={duration}
          drainCap={params.flood.drainCap}
          metric={metric}
          onMetricChange={setMetric}
        />
      )}

      {/* 100 回試行 */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold">乱数を変えて 100 回ずつ回した平均</h3>
            <p className="text-xs text-muted">
              水の動きは同じまま、世帯の顔ぶれ (高齢者・人数・車) と出発の遅れ、通り抜ける車、運転手の判断を変えて 100 回試行します。数秒かかります。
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
                  <th className="py-1 pr-3 font-semibold">指標</th>
                  <th className="py-1 pr-3 font-semibold">左: {label("left")}</th>
                  <th className="py-1 pr-3 font-semibold">右: {label("right")}</th>
                  <th className="py-1 font-semibold">右 − 左</th>
                </tr>
              </thead>
              <tbody>
                <AggRow label="命を落とすおそれ (期待値)" a={agg.left.risk} b={agg.right.risk} unit="人" digits={2} />
                <AggRow label="うち家の中" a={agg.left.riskHome} b={agg.right.riskHome} unit="人" digits={2} />
                <AggRow label="うち歩いている途中" a={agg.left.riskWalk} b={agg.right.riskWalk} unit="人" digits={2} />
                <AggRow label="うち車の中" a={agg.left.riskCar} b={agg.right.riskCar} unit="人" digits={2} />
                <AggRow label="30 cm 以上の水の中を歩いた人" a={agg.left.waded} b={agg.right.waded} unit="人" digits={0} />
                <AggRow label="水につかった車" a={agg.left.stalledCars} b={agg.right.stalledCars} unit="台" digits={1} />
                <AggRow label="浸水した部屋に残った人" a={agg.left.trappedHome} b={agg.right.trappedHome} unit="人" digits={1} />
                <AggRow label="水に阻まれて避難をあきらめた人" a={agg.left.gaveUp} b={agg.right.gaveUp} unit="人" digits={1} />
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

function Stat({ label, value, hint, strong }: { label: string; value: string; hint?: string; strong?: boolean }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className={`font-mono font-semibold ${strong ? "text-coral" : ""}`}>
        {value}
        {hint && <span className="ml-1 text-xs font-normal text-muted">{hint}</span>}
      </dd>
    </div>
  );
}

function AggRow({ label, a, b, unit, digits }: { label: string; a: number; b: number; unit: string; digits: number }) {
  const diff = b - a;
  const eps = digits === 0 ? 0.5 : 0.5 * 10 ** -digits;
  const same = Math.abs(diff) < eps || (a > 0 && Math.abs(diff / a) < 0.02);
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
        {same ? "ほぼ同じ" : `${diff > 0 ? "+" : ""}${diff.toFixed(digits)} ${unit}（${diff < 0 ? "右" : "左"}が少ない）`}
      </td>
    </tr>
  );
}

function Legend() {
  const items: { color: string; label: string; shape: "dot" | "car" | "box" | "fill" }[] = [
    { color: "var(--series-1)", label: "水 (濃いほど深い)", shape: "fill" },
    { color: "var(--series-3)", label: "歩いて移動する人", shape: "dot" },
    { color: "var(--series-2)", label: "車", shape: "car" },
    { color: "var(--series-8)", label: "赤 = 30 cm 以上の水の中・立ち往生・浸水した部屋", shape: "dot" },
    { color: "var(--series-4)", label: "平屋・半地下 (2 階へ逃げられない家)", shape: "box" },
    { color: "var(--series-7)", label: "マンション", shape: "box" },
    { color: "var(--muted)", label: "2 階建て", shape: "box" },
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="凡例">
      {items.map((it) => (
        <li key={it.label} className="inline-flex items-center gap-1.5">
          <span
            className={`inline-block ${
              it.shape === "dot" ? "h-2.5 w-2.5 rounded-full" : it.shape === "car" ? "h-2 w-3.5" : "h-3 w-3"
            }`}
            style={
              it.shape === "box"
                ? { border: `1.5px solid ${it.color}` }
                : { background: it.color, opacity: it.shape === "fill" ? 0.6 : 1 }
            }
            aria-hidden
          />
          {it.label}
        </li>
      ))}
    </ul>
  );
}
