"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DT,
  aggregate,
  createSim,
  fmtClock,
  getStats,
  isFinished,
  step,
  type AggregateStats,
  type SimParams,
  type SimState,
  type SimStats,
} from "./model";
import { getPolicyOption, getScenario, policyOptions, scenarios } from "./scenarios";
import { CANVAS_H, CANVAS_W, renderSim, type RenderTheme } from "./render";
import { TimeChart, type ChartSeries, type Metric } from "./TimeChart";

type World = "a" | "b";
type Speed = 900 | 1800 | 3600;

const WORLD_COLOR: Record<World, string> = { a: "var(--series-1)", b: "var(--series-2)" };
const AGG_RUNS = 50;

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
    open: v("--series-3"),
    weak: v("--series-4"),
    depth: v("--series-1"),
    snow: "#a9bfd8",
  };
}

function fmtH(h: number): string {
  if (!Number.isFinite(h)) return "–";
  if (h < 1) return `${Math.round(h * 60)} 分`;
  return `${h.toFixed(1)} 時間`;
}

function fmtCarH(h: number): string {
  return `${Math.round(h).toLocaleString()} 台・時間`;
}

export function SnowClosureSim() {
  const [scenarioId, setScenarioId] = useState(scenarios[0].id);
  const [speed, setSpeed] = useState<Speed>(1800);
  const [playing, setPlaying] = useState(false);
  const [autoStarted, setAutoStarted] = useState(false);
  const [seedOffset, setSeedOffset] = useState(0);
  const [policyIds, setPolicyIds] = useState<Record<World, string>>({ a: "late", b: "p3" });
  const [unequipped, setUnequipped] = useState<number | null>(null);
  const [plowOpen, setPlowOpen] = useState(3);
  const [detourH, setDetourH] = useState(1.5);
  const [metric, setMetric] = useState<Metric>("trapped");
  const [stats, setStats] = useState<Record<World, SimStats> | null>(null);
  const [chartSeries, setChartSeries] = useState<ChartSeries[]>([]);
  const [agg, setAgg] = useState<Record<string, AggregateStats> | null>(null);
  const [aggBusy, setAggBusy] = useState(false);

  const scenario = getScenario(scenarioId);
  const params = useMemo<SimParams>(
    () => ({
      ...scenario.params,
      seed: scenario.params.seed + seedOffset,
      unequippedShare: unequipped ?? scenario.params.unequippedShare,
      plowOpen,
      detourH,
    }),
    [scenario, seedOffset, unequipped, plowOpen, detourH],
  );
  const options = useMemo(
    () => ({ a: getPolicyOption(policyIds.a), b: getPolicyOption(policyIds.b) }),
    [policyIds],
  );

  const simsRef = useRef<Record<World, SimState> | null>(null);
  const canvasRefs = useRef<Record<World, HTMLCanvasElement | null>>({ a: null, b: null });
  const rafRef = useRef<number | null>(null);
  const lastTsRef = useRef<number | null>(null);
  const accRef = useRef(0);
  const speedRef = useRef(speed);
  const themeRef = useRef<RenderTheme | null>(null);
  const aggTokenRef = useRef(0);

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

  const reset = useCallback(() => {
    simsRef.current = { a: createSim(params, options.a.policy), b: createSim(params, options.b.policy) };
    accRef.current = 0;
    lastTsRef.current = null;
    draw();
  }, [params, options, draw]);

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  // パラメータが変わったら最初から
  useEffect(() => {
    reset();
    const id = requestAnimationFrame(() => publish());
    return () => cancelAnimationFrame(id);
  }, [reset, publish]);

  // 前提が変わったら 5 つのルールの平均は捨てる
  useEffect(() => {
    aggTokenRef.current++;
    const id = requestAnimationFrame(() => {
      setAgg(null);
      setAggBusy(false);
    });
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
      while (accRef.current >= DT && n < 500) {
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

  const finished = stats ? stats.a.t >= params.hours * 3600 : false;

  // 5 つのルールを 1 つずつ計算する (画面が固まらないように間をあける)
  const runAggregate = () => {
    const token = ++aggTokenRef.current;
    setAggBusy(true);
    setAgg({});
    const p = params;
    let k = 0;
    const next = () => {
      if (token !== aggTokenRef.current) return;
      if (k >= policyOptions.length) {
        setAggBusy(false);
        return;
      }
      const opt = policyOptions[k++];
      const res = aggregate(p, opt.policy, AGG_RUNS);
      setAgg((cur) => ({ ...(cur ?? {}), [opt.id]: res }));
      setTimeout(next, 10);
    };
    setTimeout(next, 20);
  };

  const replay = () => {
    reset();
    publish();
    setPlaying(true);
  };

  return (
    <section className="space-y-4" aria-label="大雪の予防的通行止めと立ち往生のシミュレーション">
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
                setUnequipped(null);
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
                replay();
                return;
              }
              setPlaying((p) => !p);
            }}
            className="rounded-lg bg-accent px-4 py-1.5 text-sm font-semibold text-accent-fg hover:opacity-90"
          >
            {playing ? "一時停止" : finished ? "もう一度" : "再生"}
          </button>
          <button
            type="button"
            onClick={replay}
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
            title="乱数の種を変えて、別の大雪を試す"
          >
            別の大雪で
          </button>
          <div className="ml-auto flex items-center gap-1 text-xs" role="group" aria-label="再生速度">
            <span className="text-muted">速度</span>
            {([900, 1800, 3600] as const).map((sp) => (
              <button
                key={sp}
                type="button"
                aria-pressed={speed === sp}
                onClick={() => setSpeed(sp)}
                className={`rounded-md border px-2 py-1 ${
                  speed === sp ? "border-accent bg-accent-soft" : "border-border text-muted hover:text-foreground"
                }`}
              >
                ×{sp}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 text-xs">
          <span className="font-mono text-muted">
            {stats ? fmtClock(stats.a.t) : fmtClock(0)} / {fmtClock(params.hours * 3600)}
          </span>
        </div>

        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-muted hover:text-foreground">詳細設定</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">
                チェーンを持たない大型車: 大型車の {Math.round(params.unequippedShare * 100)}%
              </span>
              <input
                type="range"
                min={0}
                max={0.2}
                step={0.01}
                value={params.unequippedShare}
                onChange={(e) => setUnequipped(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">
                車を流しながら除雪できる量: 1 時間 {plowOpen.toFixed(1)} cm
              </span>
              <input
                type="range"
                min={1.5}
                max={5}
                step={0.5}
                value={plowOpen}
                onChange={(e) => setPlowOpen(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">
                一般道へ迂回すると余分にかかる時間: {detourH.toFixed(1)} 時間 (雪 4 cm/h で 2 倍)
              </span>
              <input
                type="range"
                min={0.5}
                max={4}
                step={0.5}
                value={detourH}
                onChange={(e) => setDetourH(Number(e.target.value))}
              />
            </label>
          </div>
        </details>
      </div>

      {/* 2 つの世界 */}
      <div className="grid gap-4 md:grid-cols-2">
        {(["a", "b"] as const).map((w) => {
          const st = stats?.[w];
          const opt = options[w];
          return (
            <div key={w} className="rounded-xl border border-border bg-card p-4">
              <div className="flex items-baseline gap-2">
                <span className="inline-block h-3 w-3 rounded-sm" style={{ background: WORLD_COLOR[w] }} aria-hidden />
                <h3 className="text-base font-bold">
                  {w === "a" ? "左" : "右"}: {opt.policy.name}
                </h3>
              </div>
              <div className="mt-2 flex flex-wrap gap-1 text-xs" role="group" aria-label="通行止めのルール">
                {policyOptions.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    aria-pressed={opt.id === o.id}
                    onClick={() => {
                      setPolicyIds((cur) => ({ ...cur, [w]: o.id }));
                      setPlaying(true);
                    }}
                    className={`rounded-md border px-2 py-1 ${
                      opt.id === o.id ? "border-accent bg-accent-soft" : "border-border text-muted hover:text-foreground"
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-xs text-muted">{opt.note}</p>
              <canvas
                ref={(el) => {
                  canvasRefs.current[w] = el;
                }}
                className="mx-auto mt-2 block h-auto w-full max-w-[420px]"
                style={{ aspectRatio: `${CANVAS_W} / ${CANVAS_H}` }}
                role="img"
                aria-label={`${opt.policy.name}の世界の峠の区間と、降雪・路面の雪・通行止めの推移`}
              />
              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                <Stat label="立ち往生に巻き込まれた車" value={st ? `${st.trappedTotal.toLocaleString()} 台` : "–"} />
                <Stat label="うち 3 時間以上" value={st ? `${st.trapped3h.toLocaleString()} 台` : "–"} />
                <Stat label="いちばん長い閉じ込め" value={st ? (st.maxTrappedH > 0 ? fmtH(st.maxTrappedH) : "なし") : "–"} />
                <Stat label="通行止めの時間" value={st ? (st.closedHours > 0 ? fmtH(st.closedHours) : "なし") : "–"} />
                <Stat label="一般道へ迂回した車" value={st ? `${st.diverted.toLocaleString()} 台` : "–"} />
                <Stat label="峠を通り抜けた車" value={st ? `${st.passed.toLocaleString()} 台` : "–"} />
                <Stat label="閉じ込め / 迂回の遅れ" value={st ? `${fmtCarH(st.trappedHours)} / ${fmtCarH(st.detourHours)}` : "–"} />
                <Stat label="遅れの合計" value={st ? fmtCarH(st.totalDelayHours) : "–"} />
              </dl>
            </div>
          );
        })}
      </div>

      <Legend />

      {chartSeries.length > 0 && (
        <TimeChart series={chartSeries} hours={params.hours} metric={metric} onMetricChange={setMetric} />
      )}

      {/* 5 つのルールの平均 */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold">5 つのルールを、別の大雪 {AGG_RUNS} 回ずつで比べる</h3>
            <p className="text-xs text-muted">
              雪の降り方や車の数は毎回ぶれます。同じ {AGG_RUNS} 回の大雪を 5 つのルールで迎え、遅れの合計の平均を内訳つきで並べます。
            </p>
          </div>
          <button
            type="button"
            onClick={runAggregate}
            disabled={aggBusy}
            className="rounded-lg border border-border px-3 py-1.5 text-sm hover:border-accent disabled:opacity-50"
          >
            {aggBusy ? "計算中…" : agg && Object.keys(agg).length > 0 ? "もう一度計算" : `${AGG_RUNS} 回ずつ試す`}
          </button>
        </div>
        {agg && Object.keys(agg).length > 0 && <AggView agg={agg} highlight={[options.a.id, options.b.id]} />}
      </div>
    </section>
  );
}

const PART_COLOR = {
  trapped: "var(--series-8)",
  detour: "var(--series-4)",
  slow: "var(--muted)",
};

function AggView({ agg, highlight }: { agg: Record<string, AggregateStats>; highlight: string[] }) {
  const rows = policyOptions.filter((o) => agg[o.id]);
  const maxTotal = Math.max(1, ...rows.map((o) => agg[o.id].totalDelayHours));
  return (
    <div className="mt-3 space-y-4">
      <div className="space-y-2" role="img" aria-label="ルールごとの遅れの合計 (閉じ込め・迂回・雪道の徐行) の平均">
        {rows.map((o) => {
          const a = agg[o.id];
          const parts = [
            { key: "trapped", v: a.trappedHours },
            { key: "detour", v: a.detourHours },
            { key: "slow", v: a.slowHours },
          ] as const;
          return (
            <div key={o.id} className="text-xs">
              <div className="flex justify-between">
                <span className={highlight.includes(o.id) ? "font-semibold" : "text-muted"}>{o.policy.name}</span>
                <span className="font-mono">{fmtCarH(a.totalDelayHours)}</span>
              </div>
              <div className="mt-0.5 flex h-3 w-full overflow-hidden rounded-sm bg-[var(--grid)]">
                {parts.map((pt) => (
                  <span
                    key={pt.key}
                    style={{ width: `${(pt.v / maxTotal) * 100}%`, background: PART_COLOR[pt.key] }}
                    title={`${pt.key === "trapped" ? "閉じ込め" : pt.key === "detour" ? "迂回" : "雪道の徐行"} ${fmtCarH(pt.v)}`}
                  />
                ))}
              </div>
            </div>
          );
        })}
        <ul className="flex flex-wrap gap-x-4 gap-y-1 pt-1 text-xs text-muted">
          <li className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-sm" style={{ background: PART_COLOR.trapped }} aria-hidden />
            立ち往生で閉じ込められた時間
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-sm" style={{ background: PART_COLOR.detour }} aria-hidden />
            通行止めで迂回した遅れ
          </li>
          <li className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-sm" style={{ background: PART_COLOR.slow }} aria-hidden />
            雪道で遅くなった分
          </li>
        </ul>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-1 pr-3 font-semibold">ルール</th>
              <th className="py-1 pr-3 font-semibold">立ち往生が起きた回</th>
              <th className="py-1 pr-3 font-semibold">巻き込まれた車</th>
              <th className="py-1 pr-3 font-semibold">うち 12 時間以上</th>
              <th className="py-1 pr-3 font-semibold">最長の閉じ込め</th>
              <th className="py-1 pr-3 font-semibold">通行止め</th>
              <th className="py-1 font-semibold">迂回した車</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {rows.map((o) => {
              const a = agg[o.id];
              return (
                <tr key={o.id} className="border-t border-border">
                  <td className={`py-1 pr-3 font-sans ${highlight.includes(o.id) ? "font-semibold" : ""}`}>{o.policy.name}</td>
                  <td className="py-1 pr-3">{Math.round(a.blockDayShare * 100)}%</td>
                  <td className="py-1 pr-3">{Math.round(a.trappedTotal).toLocaleString()} 台</td>
                  <td className="py-1 pr-3">{Math.round(a.trapped12h).toLocaleString()} 台</td>
                  <td className="py-1 pr-3">{fmtH(a.maxTrappedH)}</td>
                  <td className="py-1 pr-3">{fmtH(a.closedHours)}</td>
                  <td className="py-1">{Math.round(a.diverted).toLocaleString()} 台</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="mt-2 text-xs text-muted">
          「最長の閉じ込め」と「通行止め」は 1 回の大雪あたりの平均。巻き込まれなかった回は 0 として平均しています。
          迂回の遅れは、迂回先の一般道も雪で遅いものとして数えています。
        </p>
      </div>
    </div>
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

function Legend() {
  const items: { color: string; label: string }[] = [
    { color: "#a9bfd8", label: "路面の雪 (濃いほど深い)" },
    { color: "var(--muted)", label: "乗用車" },
    { color: "var(--foreground)", label: "大型車" },
    { color: "var(--series-4)", label: "チェーンを持たない大型車" },
    { color: "var(--series-8)", label: "立ち往生の行列・通行止め" },
    { color: "var(--series-1)", label: "下のグラフの線 = 路面の雪" },
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="凡例">
      {items.map((it) => (
        <li key={it.label} className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-sm" style={{ background: it.color }} aria-hidden />
          {it.label}
        </li>
      ))}
      <li className="inline-flex items-center gap-1.5">下のグラフ: 棒 = 実際の降雪、点線 = 予報</li>
    </ul>
  );
}
