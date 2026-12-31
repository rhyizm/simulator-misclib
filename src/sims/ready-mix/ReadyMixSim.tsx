"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CHANNEL_LABEL,
  DT,
  POLICIES,
  aggregate,
  createSim,
  dateLabel,
  getPolicy,
  getStats,
  isFinished,
  mixStrength,
  step,
  sweepPower,
  type AggregateStats,
  type Channel,
  type PolicyId,
  type PowerSeries,
  type SimParams,
  type SimState,
  type SimStats,
} from "./model";
import { getScenario, scenarios } from "./scenarios";
import { CANVAS_H, CANVAS_W, renderSim, type RenderTheme } from "./render";
import { TimeChart, type ChartSeries, type Metric } from "./TimeChart";
import { PowerChart } from "./PowerChart";

type Side = "left" | "right";
/** 1 秒に進める稼働日 */
type Speed = 25 | 50 | 100;

const SIDE_COLOR: Record<Side, string> = { left: "var(--series-1)", right: "var(--series-2)" };
const SWEEP_SHIFTS = [1, 0, -1, -2, -3, -4, -5, -6, -8];
const SWEEP_LOTS = [150, 50];

function readTheme(el: HTMLElement): RenderTheme {
  const cs = getComputedStyle(el);
  const v = (name: string) => cs.getPropertyValue(name).trim();
  return {
    bg: v("--card"),
    fg: v("--foreground"),
    muted: v("--muted"),
    border: v("--border"),
    grid: v("--grid"),
    normal: v("--series-1"),
    fraud: v("--series-4"),
    pass: v("--series-3"),
    fail: v("--series-8"),
    found: v("--series-7"),
  };
}

function fmtM3(v: number): string {
  return `${Math.round(v).toLocaleString("ja-JP")} m³`;
}

function foundText(st: SimStats | undefined): string {
  if (!st) return "–";
  if (st.detectedDay === null || !st.detectedBy) return "まだ";
  return dateLabel(st.detectedDay);
}

export function ReadyMixSim() {
  const [scenarioId, setScenarioId] = useState(scenarios[0].id);
  const [policies, setPolicies] = useState<Record<Side, PolicyId>>({
    left: scenarios[0].left,
    right: scenarios[0].right,
  });
  const [speed, setSpeed] = useState<Speed>(50);
  const [playing, setPlaying] = useState(false);
  const [autoStarted, setAutoStarted] = useState(false);
  const [seedOffset, setSeedOffset] = useState(0);
  const [shift, setShift] = useState<number | null>(null);
  const [margin, setMargin] = useState<number | null>(null);
  const [whistle, setWhistle] = useState<number | null>(null);
  const [auditCatch, setAuditCatch] = useState<number | null>(null);
  const [fraudDayRate, setFraudDayRate] = useState<number | null>(null);
  const [metric, setMetric] = useState<Metric>("fraudM3");
  const [stats, setStats] = useState<Record<Side, SimStats> | null>(null);
  const [chartSeries, setChartSeries] = useState<ChartSeries[]>([]);
  const [agg, setAgg] = useState<Record<Side, AggregateStats> | null>(null);
  const [aggBusy, setAggBusy] = useState(false);
  const [sweep, setSweep] = useState<PowerSeries[] | null>(null);
  const [sweepBusy, setSweepBusy] = useState(false);

  const scenario = getScenario(scenarioId);
  const params = useMemo<SimParams>(() => {
    const b = scenario.params;
    return {
      ...b,
      seed: b.seed + seedOffset,
      fraudShift: shift ?? b.fraudShift,
      margin: margin ?? b.margin,
      whistle: whistle ?? b.whistle,
      auditCatch: auditCatch ?? b.auditCatch,
      fraudDayRate: fraudDayRate ?? b.fraudDayRate,
    };
  }, [scenario, seedOffset, shift, margin, whistle, auditCatch, fraudDayRate]);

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
      {
        name: `左: ${getPolicy(sims.left.policy).short}`,
        color: SIDE_COLOR.left,
        points: sims.left.series.slice(),
        detectedDay: sims.left.detectedDay,
      },
      {
        name: `右: ${getPolicy(sims.right.policy).short}`,
        color: SIDE_COLOR.right,
        points: sims.right.series.slice(),
        detectedDay: sims.right.detectedDay,
      },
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

  useEffect(() => {
    reset();
    const id = requestAnimationFrame(() => {
      setAgg(null);
      setSweep(null);
      publish();
    });
    return () => cancelAnimationFrame(id);
  }, [reset, publish]);

  useEffect(() => {
    if (autoStarted) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const id = requestAnimationFrame(() => {
      setAutoStarted(true);
      if (!reduced) setPlaying(true);
    });
    return () => cancelAnimationFrame(id);
  }, [autoStarted]);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      themeRef.current = null;
      draw();
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [draw]);

  useEffect(() => {
    if (!playing) {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      lastTsRef.current = null;
      return;
    }
    let frames = 0;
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
        // グラフと数字の更新は 4 フレームに 1 回で十分
        if (++frames % 4 === 0) publish();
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

  const days = Math.round(params.years * 250);
  const finished = stats ? stats.left.day >= days : false;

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
      setSweep(sweepPower(params, SWEEP_SHIFTS, SWEEP_LOTS, 40));
      setSweepBusy(false);
    }, 20);
  };

  const btn = (active: boolean) =>
    `rounded-md border px-2 py-1 ${active ? "border-accent bg-accent-soft" : "border-border text-muted hover:text-foreground"}`;

  return (
    <section className="space-y-4" aria-label="生コンの抜き取り強度試験と不正の見つかり方のシミュレーション">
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
                setShift(null);
                setMargin(null);
                setPlaying(true);
              }}
              className={`rounded-lg border px-3 py-1.5 text-sm ${
                sc.id === scenarioId ? "border-accent bg-accent-soft font-semibold" : "border-border text-muted hover:text-foreground"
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
            title="乱数の種を変えて、別の 5 年間を試す"
          >
            別の乱数で
          </button>
          <div className="ml-auto flex items-center gap-1 text-xs" role="group" aria-label="再生速度">
            <span className="text-muted">速度</span>
            {([25, 50, 100] as const).map((sp) => (
              <button key={sp} type="button" aria-pressed={speed === sp} onClick={() => setSpeed(sp)} className={btn(speed === sp)}>
                {sp} 日/秒
              </button>
            ))}
          </div>
        </div>

        <label className="mt-4 flex flex-col gap-1">
          <span className="text-sm">
            不正な車の 28 日強度の変化{" "}
            <strong className="font-mono">
              {params.fraudShift > 0 ? "+" : ""}
              {params.fraudShift.toFixed(1)} N/mm²
            </strong>
            <span className="ml-1 text-xs text-muted">
              (呼び強度 {params.nominal} の {Math.round((Math.abs(params.fraudShift) / params.nominal) * 100)}%
              {params.fraudShift < 0 ? " 弱い" : params.fraudShift > 0 ? " 強い" : "。平均では変わらない"})
            </span>
          </span>
          <input
            type="range"
            min={-8}
            max={2}
            step={0.5}
            value={params.fraudShift}
            onChange={(e) => setShift(Number(e.target.value))}
          />
        </label>

        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-muted hover:text-foreground">詳細設定</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">
                配合強度の割増し {params.margin.toFixed(1)} N/mm² (配合強度 {mixStrength(params).toFixed(1)})
              </span>
              <input type="range" min={2} max={8} step={0.5} value={params.margin} onChange={(e) => setMargin(Number(e.target.value))} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">
                不正をする日の割合 {Math.round(params.fraudDayRate * 100)}% (その日の車の {Math.round(params.fraudTruckShare * 100)}% が不正な配合)
              </span>
              <input
                type="range"
                min={0.02}
                max={0.5}
                step={0.01}
                value={params.fraudDayRate}
                onChange={(e) => setFraudDayRate(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">
                内部通報の起きやすさ {(params.whistle * 100).toFixed(1)}% / 不正の日 1 日 (年に約 {Math.round(params.whistle * params.fraudDayRate * 250 * 100)}%)
              </span>
              <input type="range" min={0} max={0.02} step={0.001} value={params.whistle} onChange={(e) => setWhistle(Number(e.target.value))} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">
                監査 1 回で見つかる確率 {Math.round(params.auditCatch * 100)}% (記録が改ざんされている前提)
              </span>
              <input
                type="range"
                min={0}
                max={0.5}
                step={0.01}
                value={params.auditCatch}
                onChange={(e) => setAuditCatch(Number(e.target.value))}
              />
            </label>
          </div>
        </details>
      </div>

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
              <div className="mt-2 flex flex-wrap gap-1 text-xs" role="group" aria-label={`${side === "left" ? "左" : "右"}の工場の検査`}>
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
                aria-label={`${label(side)}の工場から出荷される生コンと試験の様子`}
              />
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
                <Stat label="見つかった" value={foundText(st)} hint={st?.detectedBy ? CHANNEL_LABEL[st.detectedBy] : undefined} />
                <Stat label="不正な生コン" value={st ? fmtM3(st.fraudM3) : "–"} />
                <Stat label="受け取った現場" value={st ? `${st.fraudSites}` : "–"} />
                <Stat label="強度試験" value={st ? `${st.tests.toLocaleString("ja-JP")} 回` : "–"} />
                <Stat label="不合格" value={st ? `${st.fails} 回` : "–"} hint={st ? `うち不正と無関係 ${st.falseFails}` : undefined} />
                <Stat
                  label="不正な車の試験の合格率"
                  value={st && st.fraudSampled > 0 ? `${(st.fraudPassRate * 100).toFixed(1)}%` : "–"}
                  hint={st ? `${st.fraudSampled} 回` : undefined}
                />
              </dl>
            </div>
          );
        })}
      </div>

      <Legend />

      {chartSeries.length > 0 && <TimeChart series={chartSeries} days={days} metric={metric} onMetricChange={setMetric} />}

      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold">乱数を変えて 100 回ずつ回した平均</h3>
            <p className="text-xs text-muted">1 回の 5 年間は偶然に左右されるので、同じ条件で 100 通りの 5 年間を回して平均を取ります。</p>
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
                  <th className="py-1 pr-3 font-semibold">左: {getPolicy(policies.left).short}</th>
                  <th className="py-1 pr-3 font-semibold">右: {getPolicy(policies.right).short}</th>
                  <th className="py-1 font-semibold">右 − 左</th>
                </tr>
              </thead>
              <tbody>
                <AggRow label="5 年以内に見つかった" a={agg.left.detectedShare * 100} b={agg.right.detectedShare * 100} unit="%" better="high" digits={0} />
                <AggRow label="見つかるまで (見つからなければ 5 年)" a={agg.left.yearsToDetect} b={agg.right.yearsToDetect} unit="年" better="low" digits={2} />
                <AggRow label="出荷された不正な生コン" a={agg.left.fraudM3} b={agg.right.fraudM3} unit="m³" better="low" digits={0} />
                <AggRow label="受け取った現場" a={agg.left.fraudSites} b={agg.right.fraudSites} unit="現場" better="low" />
                <AggRow
                  label="うち本当に呼び強度を下回った量"
                  a={agg.left.belowNominalFraudM3}
                  b={agg.right.belowNominalFraudM3}
                  unit="m³"
                  better="low"
                  digits={0}
                />
                <AggRow label="強度試験の回数" a={agg.left.tests} b={agg.right.tests} unit="回" better="low" digits={0} />
                <AggRow label="不正と無関係の不合格" a={agg.left.falseFails} b={agg.right.falseFails} unit="回" better="low" />
                <AggRow
                  label="不正な車を選んだ試験の合格率"
                  a={agg.left.fraudPassRate * 100}
                  b={agg.right.fraudPassRate * 100}
                  unit="%"
                  better="low"
                />
              </tbody>
            </table>
            <ChannelNote agg={agg} />
          </div>
        )}
      </div>

      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold">どれだけ弱くなれば、強度試験で見つかるのか</h3>
            <p className="text-xs text-muted">
              いまの設定のまま、不正な車の強度の変化を +1〜−8 N/mm² に変え、強度試験の不合格だけで 1 年以内に見つかる割合を、それぞれ 40 回試行して描きます。
            </p>
          </div>
          <button
            type="button"
            onClick={runSweep}
            disabled={sweepBusy}
            className="rounded-lg border border-border px-3 py-1.5 text-sm hover:border-accent disabled:opacity-50"
          >
            {sweepBusy ? "計算中…" : sweep ? "もう一度計算" : "強度の変化を変えて比べる"}
          </button>
        </div>
        {sweep && (
          <div className="mt-3">
            <PowerChart lines={sweep} current={params.fraudShift} />
          </div>
        )}
      </div>
    </section>
  );
}

function ChannelNote({ agg }: { agg: Record<Side, AggregateStats> }) {
  const parts = (a: AggregateStats) =>
    (Object.keys(a.byChannel) as Channel[])
      .filter((k) => a.byChannel[k] >= 0.005)
      .sort((x, y) => a.byChannel[y] - a.byChannel[x])
      .map((k) => `${CHANNEL_LABEL[k]} ${Math.round(a.byChannel[k] * 100)}%`)
      .join("、");
  return (
    <p className="mt-3 text-sm text-muted">
      見つかったきっかけ — 左: {parts(agg.left) || "なし"} / 右: {parts(agg.right) || "なし"}
    </p>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-mono font-semibold">
        {value}
        {hint && <span className="ml-1 block text-xs font-normal text-muted">{hint}</span>}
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
  const eps = Math.pow(10, -digits) / 2;
  const same = Math.abs(diff) < eps || (a > 0 && Math.abs(diff / a) < 0.01);
  const bWins = better === "high" ? diff > 0 : diff < 0;
  const f = (v: number) => v.toLocaleString("ja-JP", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return (
    <tr className="border-t border-border">
      <td className="py-1 pr-3">{label}</td>
      <td className="py-1 pr-3 font-mono">
        {f(a)} {unit}
      </td>
      <td className="py-1 pr-3 font-mono">
        {f(b)} {unit}
      </td>
      <td className="py-1 font-mono text-muted">
        {same ? "ほぼ同じ" : `${diff > 0 ? "+" : ""}${f(diff)} ${unit}（${bWins ? "右" : "左"}がよい）`}
      </td>
    </tr>
  );
}

function Legend() {
  const items: { color: string; label: string; square?: boolean }[] = [
    { color: "var(--series-1)", label: "ふつうの生コン" },
    { color: "var(--series-4)", label: "不正な配合の生コン" },
    { color: "var(--series-3)", label: "試験に合格", square: true },
    { color: "var(--series-8)", label: "試験に不合格", square: true },
    { color: "var(--series-7)", label: "不正が見つかった" },
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="凡例">
      {items.map((it) => (
        <li key={it.label} className="inline-flex items-center gap-1.5">
          <span className={`inline-block h-3 w-3 ${it.square ? "rounded-[2px]" : "rounded-full"}`} style={{ background: it.color }} aria-hidden />
          {it.label}
        </li>
      ))}
      <li>白い枠 = きょう打設している現場。グラフの縦線 = 合格の線 (1 回の試験は 85% 以上、3 回の平均は呼び強度以上)</li>
    </ul>
  );
}
