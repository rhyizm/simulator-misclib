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
  step,
  sweepShare,
  type AggregateStats,
  type PolicyId,
  type SimParams,
  type SimState,
  type SimStats,
} from "./model";
import { getScenario, scenarios } from "./scenarios";
import { CANVAS_H, CANVAS_W, fmtClock, renderSim, type RenderTheme } from "./render";
import { TimeChart, type ChartSeries } from "./TimeChart";
import { SweepChart, type SweepMetric, type SweepSeries } from "./SweepChart";

type Side = "left" | "right";
type Speed = 1 | 3 | 10;

const SIDE_COLOR: Record<Side, string> = { left: "var(--series-1)", right: "var(--series-2)" };
const SWEEP_SHARES = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
/** 再生速度 ×1 のときの「1 秒あたりのシミュレーションの分」 */
const MIN_PER_SEC = 4;

function readTheme(el: HTMLElement): RenderTheme {
  const cs = getComputedStyle(el);
  const v = (name: string) => cs.getPropertyValue(name).trim();
  return {
    bg: v("--card"),
    fg: v("--foreground"),
    muted: v("--muted"),
    border: v("--border"),
    grid: v("--grid"),
    driver: v("--series-1"),
    okihai: v("--series-4"),
    box: v("--series-3"),
    pickup: v("--series-7"),
    fail: v("--series-8"),
  };
}

function pct(v: number, digits = 1): string {
  return `${(v * 100).toFixed(digits)}%`;
}

function fmtHours(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return `${h} 時間 ${m} 分`;
}

export function OkihaiSim() {
  const [scenarioId, setScenarioId] = useState(scenarios[0].id);
  const [policies, setPolicies] = useState<Record<Side, PolicyId>>({
    left: scenarios[0].left,
    right: scenarios[0].right,
  });
  const [speed, setSpeed] = useState<Speed>(3);
  const [playing, setPlaying] = useState(false);
  const [autoStarted, setAutoStarted] = useState(false);
  const [seedOffset, setSeedOffset] = useState(0);
  const [diverse, setDiverse] = useState<number | null>(null);
  const [selection, setSelection] = useState<number | null>(null);
  const [aptOk, setAptOk] = useState<number | null>(null);
  const [theft, setTheft] = useState<number | null>(null);
  const [notifyResp, setNotifyResp] = useState<number | null>(null);
  const [metric, setMetric] = useState<"delivered" | "fails">("fails");
  const [stats, setStats] = useState<Record<Side, SimStats> | null>(null);
  const [chartSeries, setChartSeries] = useState<ChartSeries[]>([]);
  const [agg, setAgg] = useState<Record<Side, AggregateStats> | null>(null);
  const [aggBusy, setAggBusy] = useState(false);
  const [sweep, setSweep] = useState<SweepSeries[] | null>(null);
  const [sweepBusy, setSweepBusy] = useState(false);
  const [sweepMetric, setSweepMetric] = useState<SweepMetric>("redeliveryRate");

  const scenario = getScenario(scenarioId);
  const params = useMemo<SimParams>(() => {
    const b = scenario.params;
    return {
      ...b,
      seed: b.seed + seedOffset,
      diverseShare: diverse ?? b.diverseShare,
      selection: selection ?? b.selection,
      aptOkihaiAllowed: aptOk ?? b.aptOkihaiAllowed,
      theftRate: theft ?? b.theftRate,
      notifyResponse: notifyResp ?? b.notifyResponse,
    };
  }, [scenario, seedOffset, diverse, selection, aptOk, theft, notifyResp]);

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
      accRef.current += real * speedRef.current * MIN_PER_SEC;
      let n = 0;
      while (accRef.current >= DT && n < 400) {
        step(sims.left, DT);
        step(sims.right, DT);
        accRef.current -= DT;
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

  const finished = !!stats && stats.left.finished && stats.right.finished;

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
      setSweep(
        (["left", "right"] as const).map((side) => ({
          name: `${side === "left" ? "左" : "右"}: ${label(side)}`,
          color: SIDE_COLOR[side],
          points: sweepShare(params, policies[side], SWEEP_SHARES, 40),
        })),
      );
      setSweepBusy(false);
    }, 20);
  };

  const btn = (active: boolean) =>
    `rounded-md border px-2 py-1 ${active ? "border-accent bg-accent-soft" : "border-border text-muted hover:text-foreground"}`;

  return (
    <section className="space-y-4" aria-label="宅配便の受け取り方のシミュレーション">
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
                setDiverse(null);
                setSelection(null);
                setAptOk(null);
                setTheft(null);
                setNotifyResp(null);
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
            title="乱数の種を変えて、別の 1 日を試す"
          >
            別の日で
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
              置き配・宅配ボックスなどを選んでいる世帯{" "}
              <strong className="font-mono">{Math.round(params.diverseShare * 100)}%</strong>
              <span className="ml-1 text-xs text-muted">(いま 31%、2030 年度の目標 50%)</span>
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={params.diverseShare}
              onChange={(e) => setDiverse(Number(e.target.value))}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm">
              選ぶのは留守がちな世帯から{" "}
              <strong className="font-mono">{Math.round(params.selection * 100)}%</strong>
              <span className="ml-1 text-xs text-muted">(0% = 留守かどうかと無関係)</span>
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.1}
              value={params.selection}
              onChange={(e) => setSelection(Number(e.target.value))}
            />
          </label>
        </div>

        <div className="mt-2 font-mono text-xs text-muted">
          時刻 {stats ? fmtClock(stats.left.t) : "8:00"}
        </div>

        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-muted hover:text-foreground">詳細設定</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">置き配を認めているマンション {Math.round(params.aptOkihaiAllowed * 100)}%</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={params.aptOkihaiAllowed}
                onChange={(e) => setAptOk(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">
                置き配の盗難 1 万個あたり {(params.theftRate * 10000).toFixed(0)} 個 (戸建て)
              </span>
              <input
                type="range"
                min={0}
                max={0.005}
                step={0.0002}
                value={params.theftRate}
                onChange={(e) => setTheft(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">
                通知を見て受け取り方を変える人 {Math.round(params.notifyResponse * 100)}%
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={params.notifyResponse}
                onChange={(e) => setNotifyResp(Number(e.target.value))}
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
              <div className="mt-2 flex flex-wrap gap-1 text-xs" role="group" aria-label={`${side === "left" ? "左" : "右"}の世界のルール`}>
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
                aria-label={`${pol.label}の配達エリアの様子`}
              />
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
                <Stat label="再配達率" value={st ? pct(st.redeliveryRate) : "–"} hint={st ? `${st.fails} 回` : undefined} />
                <Stat label="届けた荷物" value={st ? `${st.delivered} 個` : "–"} />
                <Stat label="対面以外で届けた" value={st ? pct(st.nonFaceShare, 0) : "–"} />
                <Stat label="不在の家で使った時間" value={st ? `${Math.round(st.wastedMin)} 分` : "–"} />
                <Stat label="ドライバーの仕事" value={st ? fmtHours(st.workMin) : "–"} />
                <Stat label="翌日以降へ" value={st ? `${st.nextDay} 個` : "–"} />
                <Stat label="ボックス満杯" value={st ? `${st.lockerFull} 回` : "–"} />
                <Stat label="置き配の事故" value={st ? `${st.theft + st.damage + st.misplace} 件` : "–"} hint="盗難・濡れ・誤配" />
              </dl>
            </div>
          );
        })}
      </div>

      <Legend />

      {chartSeries.length > 0 && <TimeChart series={chartSeries} metric={metric} onMetricChange={setMetric} />}

      {/* 100 日試行 */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold">乱数を変えて 100 日ずつ回した平均</h3>
            <p className="text-xs text-muted">
              1 日だけでは偶然に左右されるので、同じ町で 100 日分 (毎日ちがう荷物と在宅) を試行して平均を取ります。置き配の事故はまれなので、実際に起きた数ではなく期待値を 1 万個あたりに直して示します。
            </p>
          </div>
          <button
            type="button"
            onClick={runAggregate}
            disabled={aggBusy}
            className="rounded-lg border border-border px-3 py-1.5 text-sm hover:border-accent disabled:opacity-50"
          >
            {aggBusy ? "計算中…" : agg ? "もう一度計算" : "100 日試行する"}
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
                <AggRow label="再配達率" a={agg.left.redeliveryRate * 100} b={agg.right.redeliveryRate * 100} unit="%" better="low" />
                <AggRow label="不在の家で使った時間 (1 日)" a={agg.left.wastedMin} b={agg.right.wastedMin} unit="分" better="low" />
                <AggRow label="ドライバーの仕事 (1 日)" a={agg.left.workMin / 60} b={agg.right.workMin / 60} unit="時間" better="low" digits={2} />
                <AggRow label="宅配ボックス満杯 (1 日)" a={agg.left.lockerFull} b={agg.right.lockerFull} unit="回" better="low" />
                <AggRow label="翌日以降へ (1 日)" a={agg.left.nextDay} b={agg.right.nextDay} unit="個" better="low" />
                <AggRow label="置き配の盗難 (1 万個あたり)" a={agg.left.theftPer10k} b={agg.right.theftPer10k} unit="個" better="low" />
                <AggRow label="雨濡れ・汚損 (1 万個あたり)" a={agg.left.damagePer10k} b={agg.right.damagePer10k} unit="個" better="low" />
                <AggRow label="置き場所の間違い (1 万個あたり)" a={agg.left.misplacePer10k} b={agg.right.misplacePer10k} unit="個" better="low" />
                <AggRow
                  label="受取人の負担になりうる損失 (1 万個あたり)"
                  a={agg.left.lossPer10k / 10000}
                  b={agg.right.lossPer10k / 10000}
                  unit="万円"
                  better="low"
                />
              </tbody>
            </table>
            <p className="mt-2 text-xs text-muted">
              損失は、盗難 1 個 6,000 円、雨濡れ・汚損 1 個 3,000 円として計算。新しい約款では、指定された場所に置いた時点で引き渡しが終わるので、そのあとの盗難や雨濡れは原則として受取人の側のリスクになります。置き場所の間違いは配達側の責任です。
            </p>
          </div>
        )}
      </div>

      {/* 割合を変えて比べる */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold">置き配などを選ぶ世帯が何割になれば再配達は消えるのか</h3>
            <p className="text-xs text-muted">
              左右の世界で、置き配・宅配ボックス・コンビニなどを選んでいる世帯を 0% から 100% まで 10% ずつ変え、それぞれ 40 日試行した平均を描きます。
            </p>
          </div>
          <button
            type="button"
            onClick={runSweep}
            disabled={sweepBusy}
            className="rounded-lg border border-border px-3 py-1.5 text-sm hover:border-accent disabled:opacity-50"
          >
            {sweepBusy ? "計算中…" : sweep ? "もう一度計算" : "割合を変えて比べる"}
          </button>
        </div>
        {sweep && (
          <div className="mt-3">
            <div className="mb-2 flex flex-wrap gap-1 text-xs" role="tablist" aria-label="グラフの指標">
              {(
                [
                  ["redeliveryRate", "再配達率"],
                  ["workMin", "ドライバーの仕事"],
                  ["troublePer10k", "置き配の事故"],
                ] as const
              ).map(([m, l]) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={sweepMetric === m}
                  onClick={() => setSweepMetric(m)}
                  className={btn(sweepMetric === m)}
                >
                  {l}
                </button>
              ))}
            </div>
            <SweepChart series={sweep} currentShare={params.diverseShare} metric={sweepMetric} />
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
  const eps = 0.5 * Math.pow(10, -digits);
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
  const items: { color: string; label: string; outline?: boolean; round?: boolean }[] = [
    { color: "var(--muted)", label: "対面で受け取る世帯", outline: true },
    { color: "var(--series-4)", label: "置き配" },
    { color: "var(--series-3)", label: "宅配ボックス (マンションの下端は使用中のボックス)" },
    { color: "var(--series-7)", label: "コンビニ・ロッカー受け取り" },
    { color: "var(--series-1)", label: "ドライバー", round: true },
    { color: "var(--series-8)", label: "赤い × = 不在で持ち戻り / ! = 置き配の事故" },
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="凡例">
      {items.map((it) => (
        <li key={it.label} className="inline-flex items-center gap-1.5">
          <span
            className={`inline-block h-3 w-3 ${it.round ? "rounded-full" : "rounded-[2px]"}`}
            style={it.outline ? { border: `1px solid ${it.color}` } : { background: it.color }}
            aria-hidden
          />
          {it.label}
        </li>
      ))}
    </ul>
  );
}
