"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DT,
  POLICIES,
  aggregate,
  comparePolicies,
  createSim,
  getPolicy,
  getStats,
  isFinished,
  step,
  type AggregateStats,
  type PolicyId,
  type PolicyPoint,
  type SimParams,
  type SimState,
  type SimStats,
} from "./model";
import { getScenario, scenarios } from "./scenarios";
import { CANVAS_H, CANVAS_W, renderSim, type RenderTheme } from "./render";
import { TimeChart, type ChartSeries, type Metric } from "./TimeChart";
import { PolicyChart } from "./PolicyChart";

type Side = "left" | "right";
/** 1 秒に進める月数 */
type Speed = 3 | 6 | 12;

const SIDE_COLOR: Record<Side, string> = { left: "var(--series-1)", right: "var(--series-2)" };

function readTheme(el: HTMLElement): RenderTheme {
  const cs = getComputedStyle(el);
  const v = (name: string) => cs.getPropertyValue(name).trim();
  return {
    bg: v("--card"),
    fg: v("--foreground"),
    muted: v("--muted"),
    border: v("--border"),
    grid: v("--grid"),
    ok: v("--series-3"),
    limited: v("--series-4"),
    halted: v("--series-8"),
    entering: v("--series-1"),
  };
}

export function DrugShortageSim() {
  const [scenarioId, setScenarioId] = useState(scenarios[0].id);
  const [policies, setPolicies] = useState<Record<Side, PolicyId>>({
    left: scenarios[0].left,
    right: scenarios[0].right,
  });
  const [speed, setSpeed] = useState<Speed>(6);
  const [playing, setPlaying] = useState(false);
  const [autoStarted, setAutoStarted] = useState(false);
  const [seedOffset, setSeedOffset] = useState(0);
  const [inflation, setInflation] = useState<number | null>(null);
  const [hazardMult, setHazardMult] = useState<number | null>(null);
  const [perMaker, setPerMaker] = useState<number | null>(null);
  const [metric, setMetric] = useState<Metric>("shortDrugs");
  const [stats, setStats] = useState<Record<Side, SimStats> | null>(null);
  const [chartSeries, setChartSeries] = useState<ChartSeries[]>([]);
  const [agg, setAgg] = useState<Record<Side, AggregateStats> | null>(null);
  const [aggBase, setAggBase] = useState<number | null>(null);
  const [aggBusy, setAggBusy] = useState(false);
  const [cmp, setCmp] = useState<PolicyPoint[] | null>(null);
  const [cmpBusy, setCmpBusy] = useState(false);

  const scenario = getScenario(scenarioId);
  const params = useMemo<SimParams>(() => {
    const b = scenario.params;
    return {
      ...b,
      seed: b.seed + seedOffset,
      costInflation: inflation ?? b.costInflation,
      hazardLossMult: hazardMult ?? b.hazardLossMult,
      discountPerMaker: perMaker ?? b.discountPerMaker,
    };
  }, [scenario, seedOffset, inflation, hazardMult, perMaker]);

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
      setCmp(null);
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

  // アニメーションループ (1 ステップ = 1 か月)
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

  const finished = stats ? stats.left.month >= params.months : false;

  const runAggregate = () => {
    setAggBusy(true);
    setTimeout(() => {
      setAgg({ left: aggregate(params, policies.left, 100), right: aggregate(params, policies.right, 100) });
      setAggBase(aggregate(params, "frozen", 100).spend);
      setAggBusy(false);
    }, 20);
  };

  const runCompare = () => {
    setCmpBusy(true);
    setTimeout(() => {
      setCmp(comparePolicies(params, 30));
      setCmpBusy(false);
    }, 20);
  };

  const btn = (active: boolean) =>
    `rounded-md border px-2 py-1 ${active ? "border-accent bg-accent-soft" : "border-border text-muted hover:text-foreground"}`;

  const highlight = useMemo(() => {
    const h = {} as Record<PolicyId, string | undefined>;
    h[policies.left] = SIDE_COLOR.left;
    if (policies.right !== policies.left) h[policies.right] = SIDE_COLOR.right;
    return h;
  }, [policies]);

  return (
    <section className="space-y-4" aria-label="薬価の改定と薬の品薄のシミュレーション">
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
                setInflation(null);
                setHazardMult(null);
                setPerMaker(null);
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
            title="乱数の種を変えて、別の 10 年を試す"
          >
            別の乱数で
          </button>
          <div className="ml-auto flex items-center gap-1 text-xs" role="group" aria-label="再生速度">
            <span className="text-muted">速度</span>
            {([3, 6, 12] as const).map((sp) => (
              <button key={sp} type="button" aria-pressed={speed === sp} onClick={() => setSpeed(sp)} className={btn(speed === sp)}>
                {sp} か月/秒
              </button>
            ))}
          </div>
        </div>

        <label className="mt-4 flex flex-col gap-1">
          <span className="text-sm">
            原価の上がり方 <strong className="font-mono">年 {(params.costInflation * 100).toFixed(1)}%</strong>
            <span className="ml-1 text-xs text-muted">(原薬の輸入価格・人件費・電気代。薬価は上がらないので、そのまま利幅を削る)</span>
          </span>
          <input
            type="range"
            min={0}
            max={0.06}
            step={0.005}
            value={params.costInflation}
            onChange={(e) => setInflation(Number(e.target.value))}
          />
        </label>

        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-muted hover:text-foreground">詳細設定</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">
                値引き競争の強さ: 作る会社が 1 社増えるごとに値引き +{(params.discountPerMaker * 100).toFixed(1)}%
                (5 社なら {(Math.min(0.15, params.discountBase + params.discountPerMaker * 4) * 100).toFixed(1)}%)
              </span>
              <input
                type="range"
                min={0}
                max={0.03}
                step={0.002}
                value={params.discountPerMaker}
                onChange={(e) => setPerMaker(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">
                赤字の会社ほど品質問題が起きやすい: 最大 {params.hazardLossMult.toFixed(1)} 倍
                (1 = 利益と関係なく起きる)
              </span>
              <input
                type="range"
                min={1}
                max={8}
                step={0.5}
                value={params.hazardLossMult}
                onChange={(e) => setHazardMult(Number(e.target.value))}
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
                  {side === "left" ? "左" : "右"}: {label(side)}
                </h3>
              </div>
              <div className="mt-2 flex flex-wrap gap-1 text-xs" role="group" aria-label={`${side === "left" ? "左" : "右"}の世界の方針`}>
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
                aria-label={`${label(side)}の世界の、12 種類の薬と 8 つの会社の出荷の様子`}
              />
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
                <Stat label="品薄だった薬 × 月" value={st ? `${st.shortDrugMonths}` : "–"} />
                <Stat label="手に入らなかった" value={st ? `${st.unmetPct.toFixed(2)}%` : "–"} hint="先発品でも" />
                <Stat label="限定・停止の品目" value={st ? `${st.limitedPct.toFixed(1)}%` : "–"} hint="期間平均" />
                <Stat label="撤退した品目" value={st ? `${st.exits}` : "–"} hint={st ? `参入 ${st.entries}` : undefined} />
                <Stat label="業務停止" value={st ? `${st.haltEvents} 回` : "–"} />
                <Stat label="薬剤費の累計" value={st ? st.spend.toFixed(1) : "–"} hint="か月分" />
              </dl>
            </div>
          );
        })}
      </div>

      {chartSeries.length > 0 && <TimeChart series={chartSeries} params={params} metric={metric} onMetricChange={setMetric} />}

      {/* 100 回試行 */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold">乱数を変えて 100 回ずつ回した平均</h3>
            <p className="text-xs text-muted">
              どの会社がどの薬を作るか、いつ業務停止が起きるかは乱数で決まるので、同じ条件の 10 年を 100 回ずつ回して平均を取ります。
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
        {agg && aggBase && (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="py-1 pr-3 font-semibold">指標 (10 年間)</th>
                  <th className="py-1 pr-3 font-semibold">左: {label("left")}</th>
                  <th className="py-1 pr-3 font-semibold">右: {label("right")}</th>
                  <th className="py-1 font-semibold">右 − 左</th>
                </tr>
              </thead>
              <tbody>
                <AggRow label="品薄だった薬 × 月" a={agg.left.shortDrugMonths} b={agg.right.shortDrugMonths} unit="" better="low" />
                <AggRow
                  label="品薄が 1 年以上続いた薬"
                  a={agg.left.longShortageDrugs}
                  b={agg.right.longShortageDrugs}
                  unit="種類"
                  better="low"
                />
                <AggRow label="先発品でも手に入らなかった" a={agg.left.unmetPct} b={agg.right.unmetPct} unit="%" better="low" digits={2} />
                <AggRow label="限定出荷・供給停止の品目" a={agg.left.limitedPct} b={agg.right.limitedPct} unit="%" better="low" />
                <AggRow label="撤退した品目" a={agg.left.exits} b={agg.right.exits} unit="" better="low" />
                <AggRow label="10 年後に作っている品目" a={agg.left.products} b={agg.right.products} unit="" better="high" />
                <AggRow label="業務停止" a={agg.left.haltEvents} b={agg.right.haltEvents} unit="回" better="low" />
                <AggRow label="10 年後の平均薬価 (最初 = 100)" a={agg.left.priceIdx} b={agg.right.priceIdx} unit="" better="none" />
                <AggRow
                  label="薬剤費 (据え置き = 100)"
                  a={(agg.left.spend / aggBase) * 100}
                  b={(agg.right.spend / aggBase) * 100}
                  unit=""
                  better="low"
                />
              </tbody>
            </table>
            <p className="mt-3 text-xs text-muted">
              薬剤費は、薬局に届いた後発品の薬価と、届かなかった分のうち 6 割を先発品 (後発品の 2.5 倍の値段) で置き換えた費用の合計です。
            </p>
          </div>
        )}
      </div>

      {/* 7 つの方針を並べる */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold">7 つの方針を、薬剤費と品薄で並べる</h3>
            <p className="text-xs text-muted">
              いまのシナリオと設定で、7 つの方針をそれぞれ 30 回ずつ回した平均です。左下ほど「安くて、棚も空かない」。
              色のついた点が、左右で選んでいる方針です。
            </p>
          </div>
          <button
            type="button"
            onClick={runCompare}
            disabled={cmpBusy}
            className="rounded-lg border border-border px-3 py-1.5 text-sm hover:border-accent disabled:opacity-50"
          >
            {cmpBusy ? "計算中…" : cmp ? "もう一度計算" : "7 つの方針を比べる"}
          </button>
        </div>
        {cmp && (
          <div className="mt-3">
            <PolicyChart points={cmp} highlight={highlight} />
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
  better: "high" | "low" | "none";
  digits?: number;
}) {
  const diff = b - a;
  const eps = digits >= 2 ? 0.005 : 0.05;
  const same = Math.abs(diff) < eps || (a > 0 && Math.abs(diff / a) < 0.01);
  const bWins = better === "high" ? diff > 0 : diff < 0;
  const u = unit ? ` ${unit}` : "";
  return (
    <tr className="border-t border-border">
      <td className="py-1 pr-3">{label}</td>
      <td className="py-1 pr-3 font-mono">
        {a.toFixed(digits)}
        {u}
      </td>
      <td className="py-1 pr-3 font-mono">
        {b.toFixed(digits)}
        {u}
      </td>
      <td className="py-1 font-mono text-muted">
        {same
          ? "ほぼ同じ"
          : `${diff > 0 ? "+" : ""}${diff.toFixed(digits)}${u}${better === "none" ? "" : `（${bWins ? "右" : "左"}がよい）`}`}
      </td>
    </tr>
  );
}
