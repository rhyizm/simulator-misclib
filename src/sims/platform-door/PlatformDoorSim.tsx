"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  aggregatePair,
  createSim,
  drawWorld,
  fmtYM,
  getStats,
  isFinished,
  step,
  type AggregateStats,
  type SimParams,
  type SimState,
  type SimStats,
} from "./model";
import { POLICIES, POLICY_IDS, describePolicy, getScenario, scenarios, type PolicyId } from "./scenarios";
import { CANVAS_H, CANVAS_W, renderSim, type RenderTheme } from "./render";
import { TimeChart, type ChartSeries, type Metric } from "./TimeChart";

type World = "a" | "b";
/** 1 秒に進む月数 */
type Speed = 3 | 12 | 36;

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
    door: v("--series-3"),
    fresh: v("--series-4"),
    danger: v("--series-8"),
    blocked: v("--series-3"),
  };
}

function fmtOku(v: number): string {
  return `${Math.round(v).toLocaleString("ja-JP")} 億円`;
}

export function PlatformDoorSim() {
  const [scenarioId, setScenarioId] = useState(scenarios[0].id);
  const [speed, setSpeed] = useState<Speed>(12);
  const [playing, setPlaying] = useState(false);
  const [autoStarted, setAutoStarted] = useState(false);
  const [seedOffset, setSeedOffset] = useState(0);
  const [policyIds, setPolicyIds] = useState<Record<World, PolicyId> | null>(null);
  const [budget, setBudget] = useState<number | null>(null);
  const [displacement, setDisplacement] = useState<number | null>(null);
  const [metric, setMetric] = useState<Metric>("cumDeathsExp");
  const [stats, setStats] = useState<Record<World, SimStats> | null>(null);
  const [chartSeries, setChartSeries] = useState<ChartSeries[]>([]);
  const [agg, setAgg] = useState<[AggregateStats, AggregateStats] | null>(null);
  const [aggBusy, setAggBusy] = useState(false);

  const scenario = getScenario(scenarioId);
  const params = useMemo<SimParams>(() => {
    const base = scenario.params;
    return {
      ...base,
      seed: base.seed + seedOffset,
      budget: budget ?? base.budget,
      displacement: displacement ?? base.displacement,
    };
  }, [scenario, seedOffset, budget, displacement]);

  const ids = policyIds ?? { a: scenario.policies[0], b: scenario.policies[1] };
  const world = useMemo(() => drawWorld(params), [params]);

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
    simsRef.current = {
      a: createSim(params, POLICIES[ids.a], world),
      b: createSim(params, POLICIES[ids.b], world),
    };
    accRef.current = 0;
    lastTsRef.current = null;
    draw();
  }, [params, world, ids.a, ids.b, draw]);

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

  // アニメーションループ (1 か月ずつ進める)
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
      let stepped = false;
      while (accRef.current >= 1) {
        step(sims.a);
        step(sims.b);
        accRef.current -= 1;
        stepped = true;
      }
      if (stepped) draw();
      if (stepped && ts - lastPublish > 150) {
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

  const totalMonths = params.years * 12;
  const finished = stats ? stats.a.month >= totalMonths : false;

  const runAggregate = () => {
    setAggBusy(true);
    setTimeout(() => {
      setAgg(aggregatePair(params, [POLICIES[ids.a], POLICIES[ids.b]], 100));
      setAggBusy(false);
    }, 20);
  };

  const netInfo = useMemo(() => {
    const tracks = world.units.length;
    const pax = world.units.reduce((a, u) => a + u.pax, 0);
    return { stations: world.stations.length, tracks, pax };
  }, [world]);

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
                setPolicyIds(null);
                setSeedOffset(0);
                setBudget(null);
                setDisplacement(null);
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
            title="乱数の種を変えて、別の鉄道網と別の 20 年を試す"
          >
            別の鉄道網で
          </button>
          <div className="ml-auto flex items-center gap-1 text-xs" role="group" aria-label="再生速度">
            <span className="text-muted">1 秒に</span>
            {([3, 12, 36] as const).map((sp) => (
              <button
                key={sp}
                type="button"
                aria-pressed={speed === sp}
                onClick={() => setSpeed(sp)}
                className={`rounded-md border px-2 py-1 ${
                  speed === sp ? "border-accent bg-accent-soft" : "border-border text-muted hover:text-foreground"
                }`}
              >
                {sp} か月
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 text-xs text-muted">
          <span className="font-mono">
            {stats ? fmtYM(params, Math.max(0, stats.a.month - 1)) : fmtYM(params, 0)} / {params.startYear + params.years}{" "}
            年 3 月まで
          </span>
          <span className="ml-3">
            {netInfo.stations} 駅・{netInfo.tracks} 番線・1 日 {Math.round(netInfo.pax).toLocaleString("ja-JP")} 万人
          </span>
        </div>

        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-muted hover:text-foreground">詳細設定</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">
                1 年の予算 {params.budget} 億円 (両方の世界。ここから維持費 1 番線 {Math.round(params.maintPerTrack * 100)} 百万円 / 年も払う)
              </span>
              <input
                type="range"
                min={5}
                max={200}
                step={5}
                value={params.budget}
                onChange={(e) => setBudget(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">
                突き落とそうとする人のうち、ドアのない駅を選び直す割合 {Math.round(params.displacement * 100)}% (突き落としは年{" "}
                {params.attacksPerYear} 件の世界)
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={params.displacement}
                onChange={(e) => setDisplacement(Number(e.target.value))}
              />
            </label>
          </div>
        </details>
      </div>

      {/* 2 つの世界 */}
      <div className="grid gap-4 md:grid-cols-2">
        {(["a", "b"] as const).map((w) => {
          const st = stats?.[w];
          const policy = POLICIES[ids[w]];
          return (
            <div key={w} className="rounded-xl border border-border bg-card p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-block h-3 w-3 rounded-sm" style={{ background: WORLD_COLOR[w] }} aria-hidden />
                <label className="sr-only" htmlFor={`policy-${w}`}>
                  {w === "a" ? "左" : "右"}の世界の整備の順番
                </label>
                <select
                  id={`policy-${w}`}
                  value={ids[w]}
                  onChange={(e) => {
                    setPolicyIds({ ...ids, [w]: e.target.value as PolicyId });
                    setPlaying(true);
                  }}
                  className="rounded-md border border-border bg-card px-2 py-1 text-base font-bold"
                >
                  {POLICY_IDS.map((id) => (
                    <option key={id} value={id}>
                      {POLICIES[id].name}
                    </option>
                  ))}
                </select>
              </div>
              <p className="mt-1 text-xs text-muted">{describePolicy(ids[w])}。</p>
              <canvas
                ref={(el) => {
                  canvasRefs.current[w] = el;
                }}
                className="mx-auto mt-2 block h-auto w-full max-w-[400px]"
                style={{ aspectRatio: `${CANVAS_W} / ${CANVAS_H}` }}
                role="img"
                aria-label={`${policy.name}の世界の鉄道網。駅ごとのホームドアの有無と最近の事故`}
              />
              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-0.5 text-sm">
                <dt className="text-xs text-muted">整備率 (番線ベース)</dt>
                <dd className="text-right font-mono font-semibold">
                  {st ? `${st.coverTracks.toFixed(1)}% (${st.installedTracks} / ${st.totalTracks})` : "–"}
                </dd>
                <dt className="text-xs text-muted">ドアのある番線を使う人の割合</dt>
                <dd className="text-right font-mono font-semibold">{st ? `${st.coverPax.toFixed(1)}%` : "–"}</dd>
                <dt className="text-xs text-muted">列車との接触事故 / うち亡くなった人</dt>
                <dd className="text-right font-mono font-semibold">{st ? `${st.contacts} 件 / ${st.deaths} 人` : "–"}</dd>
                <dt className="text-xs text-muted">ドアが防いだ接触事故 / 転落</dt>
                <dd className="text-right font-mono font-semibold">
                  {st ? `${st.contactsBlocked} 件 / ${st.fallsBlocked} 件` : "–"}
                </dd>
                <dt className="text-xs text-muted">転落 (列車とは接触せず)</dt>
                <dd className="text-right font-mono font-semibold">{st ? `${st.falls} 件` : "–"}</dd>
                <dt className="text-xs text-muted">突き落とし: 起きた / ドアで防いだ</dt>
                <dd className="text-right font-mono font-semibold">
                  {st ? `${st.attacks} 件 / ${st.attacksAverted} 件` : "–"}
                </dd>
                <dt className="text-xs text-muted">うち、ドアを避けて別の駅で起きた</dt>
                <dd className="text-right font-mono font-semibold">{st ? `${st.attacksDisplaced} 件` : "–"}</dd>
                <dt className="text-xs text-muted">使ったお金 (設置 + 維持)</dt>
                <dd className="text-right font-mono font-semibold">
                  {st ? `${fmtOku(st.spentInstall)} + ${fmtOku(st.spentMaint)}` : "–"}
                </dd>
              </dl>
            </div>
          );
        })}
      </div>

      <Legend />

      {chartSeries.length > 0 && (
        <TimeChart
          series={chartSeries}
          months={totalMonths}
          startYear={params.startYear}
          metric={metric}
          onMetricChange={setMetric}
        />
      )}

      {/* 統計 */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold">鉄道網と出来事を変えて 20 年を 100 回ずつ回した平均</h3>
            <p className="text-xs text-muted">
              1 回の 20 年は、どこで事故が起きるかの巡り合わせに左右されます。駅の並びと出来事を 100 通りに変え、
              左右の順番を同じ網・同じ出来事で比べて平均を取ります。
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
                  <th className="py-1 pr-3 font-semibold">{POLICIES[ids.a].name}</th>
                  <th className="py-1 font-semibold">{POLICIES[ids.b].name}</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                <AggRow label="10 年後の整備率 (番線)" a={agg[0].coverTracks10} b={agg[1].coverTracks10} fmt={(v) => `${v.toFixed(0)}%`} />
                <AggRow label="10 年後の、ドアのある番線を使う人の割合" a={agg[0].coverPax10} b={agg[1].coverPax10} fmt={(v) => `${v.toFixed(0)}%`} />
                <AggRow label="10 年間の事故死 (見込み)" a={agg[0].deathsExp10} b={agg[1].deathsExp10} fmt={(v) => `${v.toFixed(1)} 人`} />
                <AggRow label="20 年間の事故死 (見込み)" a={agg[0].stats.deathsExp} b={agg[1].stats.deathsExp} fmt={(v) => `${v.toFixed(1)} 人`} />
                <AggRow
                  label="ドアを足さなかった場合より減った事故死"
                  a={agg[0].stats.savedExp}
                  b={agg[1].stats.savedExp}
                  fmt={(v) => `${v.toFixed(1)} 人`}
                />
                <AggRow label="転落 (接触なし)" a={agg[0].stats.falls} b={agg[1].stats.falls} fmt={(v) => `${Math.round(v)} 件`} />
                <AggRow label="突き落としが起きた件数" a={agg[0].stats.attacks} b={agg[1].stats.attacks} fmt={(v) => `${v.toFixed(1)} 件`} />
                <AggRow
                  label="うち、ドアを避けて別の駅で"
                  a={agg[0].stats.attacksDisplaced}
                  b={agg[1].stats.attacksDisplaced}
                  fmt={(v) => `${v.toFixed(1)} 件`}
                />
                <AggRow label="使ったお金 (設置 + 維持)" a={agg[0].stats.spentInstall + agg[0].stats.spentMaint} b={agg[1].stats.spentInstall + agg[1].stats.spentMaint} fmt={fmtOku} />
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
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
  const items: { color: string; label: string; ring?: boolean }[] = [
    { color: "var(--series-3)", label: "ホームドアのある駅 (塗りの割合 = ドアのある番線の割合)" },
    { color: "var(--series-4)", label: "この半年で付いた駅" },
    { color: "var(--series-8)", label: "接触事故 (×は死亡・突き落とし)", ring: true },
    { color: "var(--series-3)", label: "ドアが防いだ事故", ring: true },
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="凡例">
      {items.map((it) => (
        <li key={it.label} className="inline-flex items-center gap-1.5">
          <span
            className="inline-block h-3 w-3 rounded-full"
            style={it.ring ? { border: `2px solid ${it.color}` } : { background: it.color }}
            aria-hidden
          />
          {it.label}
        </li>
      ))}
      <li className="inline-flex items-center gap-1.5">丸の大きさ = 1 日の乗降人員、太い縁 = 速い列車が通過する駅</li>
    </ul>
  );
}
