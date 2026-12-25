"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DT,
  POLICIES,
  aggregate,
  createSim,
  getPolicy,
  getStats,
  isFinished,
  ruleOf,
  step,
  sweepTradeoff,
  type AggregateStats,
  type PolicyId,
  type SimParams,
  type SimState,
  type SimStats,
  type TradeoffPoint,
  type TradeoffSeries,
} from "./model";
import { getScenario, scenarios } from "./scenarios";
import { CANVAS_H, CANVAS_W, renderSim, type RenderTheme } from "./render";
import { TimeChart, type ChartSeries, type Metric } from "./TimeChart";
import { TradeoffChart } from "./TradeoffChart";

type Side = "left" | "right";
/** 1 秒に進める日数 */
type Speed = 2 | 4 | 8;

const SIDE_COLOR: Record<Side, string> = { left: "var(--series-1)", right: "var(--series-2)" };
const SWEEP_THRESHOLDS = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4];
const SWEEP_DAYS = [2, 4, 7];

function readTheme(el: HTMLElement): RenderTheme {
  const cs = getComputedStyle(el);
  const v = (name: string) => cs.getPropertyValue(name).trim();
  return {
    bg: v("--card"),
    fg: v("--foreground"),
    muted: v("--muted"),
    border: v("--border"),
    grid: v("--grid"),
    spread: v("--series-4"),
    sick: v("--series-8"),
    recovered: v("--series-1"),
    closed: v("--series-7"),
  };
}

function policyLabel(id: PolicyId, params: SimParams): string {
  if (id !== "custom") return getPolicy(id).label;
  const r = ruleOf(params, id)!;
  return `欠席 ${Math.round(r.threshold * 100)}% で ${r.days} 日`;
}

export function FluClosureSim() {
  const [scenarioId, setScenarioId] = useState(scenarios[0].id);
  const [policies, setPolicies] = useState<Record<Side, PolicyId>>({
    left: scenarios[0].left,
    right: scenarios[0].right,
  });
  const [speed, setSpeed] = useState<Speed>(4);
  const [playing, setPlaying] = useState(false);
  const [autoStarted, setAutoStarted] = useState(false);
  const [seedOffset, setSeedOffset] = useState(0);
  const [closedMix, setClosedMix] = useState<number | null>(null);
  const [importRate, setImportRate] = useState<number | null>(null);
  const [otherAbsent, setOtherAbsent] = useState<number | null>(null);
  const [customThreshold, setCustomThreshold] = useState<number | null>(null);
  const [customDays, setCustomDays] = useState<number | null>(null);
  const [metric, setMetric] = useState<Metric>("sick");
  const [stats, setStats] = useState<Record<Side, SimStats> | null>(null);
  const [chartSeries, setChartSeries] = useState<ChartSeries[]>([]);
  const [agg, setAgg] = useState<Record<Side, AggregateStats> | null>(null);
  const [aggBusy, setAggBusy] = useState(false);
  const [sweep, setSweep] = useState<{ none: TradeoffPoint; lines: TradeoffSeries[] } | null>(null);
  const [sweepBusy, setSweepBusy] = useState(false);

  const scenario = getScenario(scenarioId);
  const params = useMemo<SimParams>(() => {
    const b = scenario.params;
    return {
      ...b,
      seed: b.seed + seedOffset,
      closedMix: closedMix ?? b.closedMix,
      importPerDay: importRate ?? b.importPerDay,
      otherAbsentRate: otherAbsent ?? b.otherAbsentRate,
      customThreshold: customThreshold ?? b.customThreshold,
      customDays: customDays ?? b.customDays,
    };
  }, [scenario, seedOffset, closedMix, importRate, otherAbsent, customThreshold, customDays]);

  const simsRef = useRef<Record<Side, SimState> | null>(null);
  const canvasRefs = useRef<Record<Side, HTMLCanvasElement | null>>({ left: null, right: null });
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);
  const accRef = useRef(0);
  const speedRef = useRef(speed);
  const themeRef = useRef<RenderTheme | null>(null);

  const label = useCallback((side: Side) => policyLabel(policies[side], params), [policies, params]);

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
      { name: `左: ${policyLabel(sims.left.policy, sims.left.params)}`, color: SIDE_COLOR.left, points: sims.left.series.slice() },
      { name: `右: ${policyLabel(sims.right.policy, sims.right.params)}`, color: SIDE_COLOR.right, points: sims.right.series.slice() },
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

  // アニメーションループ (1 ステップ = 1 日)
  useEffect(() => {
    if (!playing) {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      lastTsRef.current = null;
      return;
    }
    const loop = (ts: number) => {
      const sims = simsRef.current;
      if (!sims) return;
      if (lastTsRef.current === null) lastTsRef.current = ts;
      const real = Math.min(0.25, (ts - lastTsRef.current) / 1000);
      lastTsRef.current = ts;
      accRef.current += real * speedRef.current;
      let stepped = false;
      while (accRef.current >= DT) {
        step(sims.left);
        step(sims.right);
        accRef.current -= DT;
        stepped = true;
      }
      if (stepped) {
        draw();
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

  const finished = stats ? stats.left.day >= params.days : false;

  const runAggregate = () => {
    setAggBusy(true);
    setTimeout(() => {
      setAgg({ left: aggregate(params, policies.left, 100), right: aggregate(params, policies.right, 100) });
      setAggBusy(false);
    }, 20);
  };

  const runSweep = () => {
    setSweepBusy(true);
    setTimeout(() => {
      setSweep(sweepTradeoff(params, SWEEP_THRESHOLDS, SWEEP_DAYS, 20));
      setSweepBusy(false);
    }, 20);
  };

  const btn = (active: boolean) =>
    `rounded-md border px-2 py-1 ${active ? "border-accent bg-accent-soft" : "border-border text-muted hover:text-foreground"}`;

  const nChildren = params.grades * params.classesPerGrade * params.classSize;
  const usesCustom = policies.left === "custom" || policies.right === "custom";

  return (
    <section className="space-y-4" aria-label="インフルエンザの学級閉鎖のシミュレーション">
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
                setClosedMix(null);
                setImportRate(null);
                setOtherAbsent(null);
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
            {([2, 4, 8] as const).map((sp) => (
              <button key={sp} type="button" aria-pressed={speed === sp} onClick={() => setSpeed(sp)} className={btn(speed === sp)}>
                {sp} 日/秒
              </button>
            ))}
          </div>
        </div>

        <label className="mt-4 flex flex-col gap-1">
          <span className="text-sm">
            閉鎖中に友だちと会う強さ{" "}
            <strong className="font-mono">{Math.round(params.closedMix * 100)}%</strong>
            <span className="ml-1 text-xs text-muted">
              (教室で一緒にいるのを 100% として。公園・塾・習いごと・学童。土日は {Math.round(params.outsideMix * 100)}% で固定)
            </span>
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={params.closedMix}
            onChange={(e) => setClosedMix(Number(e.target.value))}
          />
        </label>

        <details className="mt-3 text-sm" open={usesCustom || undefined}>
          <summary className="cursor-pointer text-muted hover:text-foreground">詳細設定</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">
                「自分で決める」のしきい値: 欠席 {Math.round(params.customThreshold * 100)}% (
                {Math.ceil(params.customThreshold * params.classSize - 1e-9)} 人)
              </span>
              <input
                type="range"
                min={0.05}
                max={0.5}
                step={0.05}
                value={params.customThreshold}
                onChange={(e) => {
                  setCustomThreshold(Number(e.target.value));
                  if (!usesCustom) setPolicies((cur) => ({ ...cur, right: "custom" }));
                }}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">「自分で決める」の閉鎖日数: {params.customDays} 日 (土日を含む)</span>
              <input
                type="range"
                min={1}
                max={10}
                step={1}
                value={params.customDays}
                onChange={(e) => {
                  setCustomDays(Number(e.target.value));
                  if (!usesCustom) setPolicies((cur) => ({ ...cur, right: "custom" }));
                }}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">
                家や地域から持ち込まれる確率 {(params.importPerDay * 1000).toFixed(1)} / 1,000 人・日
              </span>
              <input
                type="range"
                min={0}
                max={0.005}
                step={0.0002}
                value={params.importPerDay}
                onChange={(e) => setImportRate(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">
                インフル以外の理由で休む子 {(params.otherAbsentRate * 100).toFixed(1)}% / 日
              </span>
              <input
                type="range"
                min={0}
                max={0.05}
                step={0.005}
                value={params.otherAbsentRate}
                onChange={(e) => setOtherAbsent(Number(e.target.value))}
              />
            </label>
          </div>
        </details>
      </div>

      {/* 2 つの学校 */}
      <div className="grid gap-4 md:grid-cols-2">
        {(["left", "right"] as const).map((side) => {
          const st = stats?.[side];
          const pol = getPolicy(policies[side]);
          return (
            <div key={side} className="rounded-xl border border-border bg-card p-4">
              <div className="flex items-baseline gap-2">
                <span className="inline-block h-3 w-3 rounded-sm" style={{ background: SIDE_COLOR[side] }} aria-hidden />
                <h3 className="text-base font-bold">
                  {side === "left" ? "左" : "右"}: {label(side)}
                </h3>
              </div>
              <div className="mt-2 flex flex-wrap gap-1 text-xs" role="group" aria-label={`${side === "left" ? "左" : "右"}の学校の方針`}>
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
                className="mx-auto mt-2 block h-auto w-full max-w-[360px]"
                style={{ aspectRatio: `${CANVAS_W} / ${CANVAS_H}` }}
                role="img"
                aria-label={`${label(side)}の学校の 18 クラスの様子`}
              />
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
                <Stat
                  label="かかった子"
                  value={st ? `${st.infectedTotal} 人` : "–"}
                  hint={st ? `${Math.round(st.attackRate * 100)}%` : undefined}
                />
                <Stat label="欠席の最大" value={st ? `${st.peakSick} 人` : "–"} hint="1 日" />
                <Stat label="閉鎖になった" value={st ? `${st.closureEvents} 回` : "–"} />
                <Stat label="閉鎖で休んだ" value={st ? `${st.closedDaysPerChild.toFixed(2)} 日` : "–"} hint="1 人あたり" />
                <Stat label="欠席と閉鎖の合計" value={st ? `${st.missedDaysPerChild.toFixed(2)} 日` : "–"} hint="1 人あたり" />
                <Stat label="ほかの欠席で閉鎖" value={st ? `${st.falseClosures} 回` : "–"} />
              </dl>
            </div>
          );
        })}
      </div>

      <Legend />

      {chartSeries.length > 0 && <TimeChart series={chartSeries} params={params} metric={metric} onMetricChange={setMetric} />}

      {/* 100 回試行 */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold">乱数を変えて 100 回ずつ回した平均</h3>
            <p className="text-xs text-muted">1 回だけでは偶然に左右されるので、同じ条件で 100 回試行して平均を取ります。</p>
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
                <AggRow label="かかった子" a={agg.left.infectedTotal} b={agg.right.infectedTotal} unit="人" better="low" />
                <AggRow label="1 日の欠席の最大" a={agg.left.peakSick} b={agg.right.peakSick} unit="人" better="low" />
                <AggRow
                  label="インフルで休んだ (1 人あたり)"
                  a={agg.left.sickPersonDays / nChildren}
                  b={agg.right.sickPersonDays / nChildren}
                  unit="日"
                  better="low"
                  digits={2}
                />
                <AggRow
                  label="閉鎖で休んだ (1 人あたり)"
                  a={agg.left.closedDaysPerChild}
                  b={agg.right.closedDaysPerChild}
                  unit="日"
                  better="low"
                  digits={2}
                />
                <AggRow
                  label="欠席と閉鎖の合計 (1 人あたり)"
                  a={agg.left.missedDaysPerChild}
                  b={agg.right.missedDaysPerChild}
                  unit="日"
                  better="low"
                  digits={2}
                />
                <AggRow label="閉鎖になった回数" a={agg.left.closureEvents} b={agg.right.closureEvents} unit="回" better="low" />
                <AggRow label="うちほかの欠席が重なって閉鎖" a={agg.left.falseClosures} b={agg.right.falseClosures} unit="回" better="low" />
                <AggRow
                  label="全校の 1 割以上が同じ日に欠席"
                  a={agg.left.bigOutbreakShare * 100}
                  b={agg.right.bigOutbreakShare * 100}
                  unit="%"
                  better="low"
                />
              </tbody>
            </table>
            <PreventedNote a={agg.left} b={agg.right} la={label("left")} lb={label("right")} />
          </div>
        )}
      </div>

      {/* しきい値と日数を変えて比べる */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold">何人休んだら、何日閉じればいいのか</h3>
            <p className="text-xs text-muted">
              いまのシナリオで、閉じるしきい値を欠席 5〜40%、閉じる日数を 2・4・7 日に変え、それぞれ 20 回試行した平均を描きます。
              四角は左右の学校 (100 回試行の結果があればその値)。
            </p>
          </div>
          <button
            type="button"
            onClick={runSweep}
            disabled={sweepBusy}
            className="rounded-lg border border-border px-3 py-1.5 text-sm hover:border-accent disabled:opacity-50"
          >
            {sweepBusy ? "計算中…" : sweep ? "もう一度計算" : "しきい値を変えて比べる"}
          </button>
        </div>
        {sweep && (
          <div className="mt-3">
            <TradeoffChart
              none={sweep.none}
              lines={sweep.lines}
              markers={
                agg
                  ? (["left", "right"] as const).map((side) => ({
                      name: `${side === "left" ? "左" : "右"}: ${label(side)}`,
                      color: SIDE_COLOR[side],
                      attackRate: agg[side].attackRate,
                      closedDaysPerChild: agg[side].closedDaysPerChild,
                    }))
                  : []
              }
            />
          </div>
        )}
      </div>
    </section>
  );
}

function PreventedNote({ a, b, la, lb }: { a: AggregateStats; b: AggregateStats; la: string; lb: string }) {
  // 閉鎖が多いほうを「強い方針」として、防げた感染 1 人あたりの閉鎖日数を出す
  const [strong, weak, ls, lw] = b.closedPersonDays >= a.closedPersonDays ? [b, a, lb, la] : [a, b, la, lb];
  const prevented = weak.infectedTotal - strong.infectedTotal;
  const extraClosed = strong.closedPersonDays - weak.closedPersonDays;
  if (extraClosed < 1) return null;
  return (
    <p className="mt-3 text-sm text-muted">
      {prevented > 0.5 ? (
        <>
          「{ls}」は「{lw}」より <strong className="text-foreground">{prevented.toFixed(1)} 人</strong> 感染を減らし、
          そのかわり元気な子が閉鎖で休んだ日が延べ <strong className="text-foreground">{Math.round(extraClosed)} 人日</strong> 増えました。
          感染を 1 人防ぐのに、延べ <strong className="text-foreground">{(extraClosed / prevented).toFixed(1)} 日</strong> の登校日を使った計算です。
        </>
      ) : (
        <>
          「{ls}」は閉鎖で休む日を延べ {Math.round(extraClosed)} 人日増やしましたが、感染はほとんど減りませんでした。
        </>
      )}
    </p>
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
  digits = 1,
}: {
  label: string;
  a: number;
  b: number;
  unit: string;
  better: "high" | "low";
  digits?: number;
}) {
  const diff = b - a;
  const eps = digits >= 2 ? 0.005 : 0.05;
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
        {same ? "ほぼ同じ" : `${diff > 0 ? "+" : ""}${diff.toFixed(digits)} ${unit}（${bWins ? "右" : "左"}が少ない）`}
      </td>
    </tr>
  );
}

function Legend() {
  const items: { color: string; label: string; ring?: boolean; faint?: boolean }[] = [
    { color: "var(--muted)", label: "かかっていない (うつったばかりの子も、まだ見分けられない)", faint: true },
    { color: "var(--series-4)", label: "うつす力がある (症状が出る前・軽くて登校)" },
    { color: "var(--series-8)", label: "発症して出席停止" },
    { color: "var(--series-1)", label: "治った", faint: true },
    { color: "var(--muted)", label: "白い輪 = インフル以外で欠席", ring: true },
    { color: "var(--series-7)", label: "紫の箱 = 閉鎖中のクラス" },
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="凡例">
      {items.map((it) => (
        <li key={it.label} className="inline-flex items-center gap-1.5">
          <span
            className="inline-block h-3 w-3 rounded-full"
            style={
              it.ring
                ? { border: `1.5px solid ${it.color}` }
                : { background: it.color, opacity: it.faint ? 0.6 : 1 }
            }
            aria-hidden
          />
          {it.label}
        </li>
      ))}
    </ul>
  );
}
