"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  POLICIES,
  WINDOW_END,
  aggregate,
  createSim,
  fmtYm,
  getStats,
  isFinished,
  step,
  type AggregateStats,
  type PolicyId,
  type SimParams,
  type SimState,
  type SimStats,
} from "./model";
import { POLICY_NOTE, POLICY_OPTIONS, getScenario, scenarios } from "./scenarios";
import { CANVAS_H, CANVAS_W, renderSim, type RenderTheme } from "./render";
import { TimeChart, type ChartSeries, type Metric } from "./TimeChart";

type World = "a" | "b";
/** 1 秒に進む月数 */
type Speed = 6 | 12 | 36;

const WORLD_COLOR: Record<World, string> = { a: "var(--series-1)", b: "var(--series-2)" };

const SHORT: Record<PolicyId, string> = {
  rule: "5 年 + 125%",
  semi: "半年ごと",
  fixed: "固定へ借り換え",
};

function readTheme(el: HTMLElement): RenderTheme {
  const cs = getComputedStyle(el);
  const v = (name: string) => cs.getPropertyValue(name).trim();
  return {
    bg: v("--card"),
    fg: v("--foreground"),
    muted: v("--muted"),
    border: v("--border"),
    grid: v("--grid"),
    low: v("--series-3"),
    mid: v("--series-4"),
    high: v("--series-8"),
    accent: v("--accent"),
  };
}

const man = (v: number) => `${v.toFixed(1)} 万円`;
const manInt = (v: number) => `${Math.round(v).toLocaleString()} 万円`;
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

export function VariableMortgageSim() {
  const [scenarioId, setScenarioId] = useState(scenarios[0].id);
  const [speed, setSpeed] = useState<Speed>(12);
  const [playing, setPlaying] = useState(false);
  const [autoStarted, setAutoStarted] = useState(false);
  const [seedOffset, setSeedOffset] = useState(0);
  const [policyIds, setPolicyIds] = useState<Record<World, PolicyId>>({ a: "rule", b: "semi" });
  const [wageGrowth, setWageGrowth] = useState(0.02);
  const [loanMultiple, setLoanMultiple] = useState(7);
  const [metric, setMetric] = useState<Metric>("over35");
  const [stats, setStats] = useState<Record<World, SimStats> | null>(null);
  const [chartSeries, setChartSeries] = useState<ChartSeries[]>([]);
  const [agg, setAgg] = useState<Record<World, AggregateStats> | null>(null);
  const [aggBusy, setAggBusy] = useState(false);

  const scenario = getScenario(scenarioId);
  const params = useMemo<SimParams>(
    () => ({ ...scenario.params, seed: scenario.params.seed + seedOffset, wageGrowth, loanMultiple }),
    [scenario, seedOffset, wageGrowth, loanMultiple],
  );
  const policies = useMemo(() => ({ a: POLICIES[policyIds.a], b: POLICIES[policyIds.b] }), [policyIds]);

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
      { name: `左: ${sims.a.policy.name}`, color: WORLD_COLOR.a, points: sims.a.series.slice() },
      { name: `右: ${sims.b.policy.name}`, color: WORLD_COLOR.b, points: sims.b.series.slice() },
    ]);
  }, []);

  const reset = useCallback(() => {
    simsRef.current = { a: createSim(params, policies.a), b: createSim(params, policies.b) };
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
      if (stepped && ts - lastPublish > 200) {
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

  const finished = stats ? stats.a.m >= WINDOW_END : false;

  const runAggregate = () => {
    setAggBusy(true);
    setTimeout(() => {
      const runs = 100;
      setAgg({ a: aggregate(params, policies.a, runs), b: aggregate(params, policies.b, runs) });
      setAggBusy(false);
    }, 20);
  };

  return (
    <section className="space-y-4" aria-label="変動金利の住宅ローンと返済ルールのシミュレーション">
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="金利の道筋">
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
            title="乱数の種を変えて、別の町・別の金利のぶれを試す"
          >
            別の町で
          </button>
          <div className="ml-auto flex items-center gap-1 text-xs" role="group" aria-label="再生速度">
            <span className="text-muted">速度</span>
            {([6, 12, 36] as const).map((sp) => (
              <button
                key={sp}
                type="button"
                aria-pressed={speed === sp}
                onClick={() => setSpeed(sp)}
                className={`rounded-md border px-2 py-1 ${
                  speed === sp ? "border-accent bg-accent-soft" : "border-border text-muted hover:text-foreground"
                }`}
              >
                {sp === 6 ? "半年/秒" : sp === 12 ? "1 年/秒" : "3 年/秒"}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 text-xs">
          <span className="font-mono text-muted">
            {stats ? fmtYm(stats.a.m) : "2025年1月"} / {fmtYm(WINDOW_END)}
          </span>
        </div>

        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-muted hover:text-foreground">詳細設定</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">2027 年以降の賃金の伸び: 年 {(wageGrowth * 100).toFixed(1)}%</span>
              <input
                type="range"
                min={0}
                max={0.04}
                step={0.005}
                value={wageGrowth}
                onChange={(e) => setWageGrowth(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">
                最近借りた人の借入額: 年収の {loanMultiple.toFixed(1)} 倍 (古い借り入れほど少し小さい)
              </span>
              <input
                type="range"
                min={5}
                max={9}
                step={0.5}
                value={loanMultiple}
                onChange={(e) => setLoanMultiple(Number(e.target.value))}
              />
            </label>
          </div>
        </details>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {(["a", "b"] as const).map((w) => {
          const st = stats?.[w];
          const pid = policyIds[w];
          return (
            <div key={w} className="rounded-xl border border-border bg-card p-4">
              <div className="flex items-baseline gap-2">
                <span className="inline-block h-3 w-3 rounded-sm" style={{ background: WORLD_COLOR[w] }} aria-hidden />
                <h3 className="text-base font-bold">
                  {w === "a" ? "左" : "右"}: {POLICIES[pid].name}
                </h3>
              </div>
              <div className="mt-2 flex flex-wrap gap-1 text-xs" role="group" aria-label="返済のルール">
                {POLICY_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={pid === opt}
                    onClick={() => {
                      setPolicyIds((cur) => ({ ...cur, [w]: opt }));
                      setPlaying(true);
                    }}
                    className={`rounded-md border px-2 py-1 ${
                      pid === opt ? "border-accent bg-accent-soft" : "border-border text-muted hover:text-foreground"
                    }`}
                  >
                    {SHORT[opt]}
                  </button>
                ))}
              </div>
              <p className="mt-1 text-xs text-muted">{POLICY_NOTE[pid]}</p>
              <canvas
                ref={(el) => {
                  canvasRefs.current[w] = el;
                }}
                className="mx-auto mt-2 block h-auto w-full max-w-[420px]"
                style={{ aspectRatio: `${CANVAS_W} / ${CANVAS_H}` }}
                role="img"
                aria-label={`${POLICIES[pid].name}の世界の 240 世帯。色は返済負担率`}
              />
              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                <Stat label="毎月の返済の平均" value={st ? man(st.avgPay) : "–"} />
                <Stat label="返済負担率の平均" value={st ? pct(st.avgBurden) : "–"} />
                <Stat label="負担率 35% 超の世帯 (いま)" value={st ? pct(st.over35Share) : "–"} />
                <Stat label="2025 年から一度でも 35% 超" value={st ? pct(st.everOver35Share) : "–"} />
                <Stat label="未払利息がある世帯" value={st ? `${st.unpaidCount} 世帯` : "–"} />
                <Stat label="未払利息の合計" value={st ? manInt(st.unpaidTotal) : "–"} />
                <Stat label="残高の平均" value={st ? manInt(st.balanceAvg) : "–"} />
                <Stat label="いまの金利が続いたら、完済までの利息" value={st ? manInt(st.costAvg) : "–"} />
              </dl>
              {st && (
                <p className="mt-2 border-t border-border pt-2 text-xs text-muted">
                  <span className="text-accent">■</span> 2021 年 4 月に 4,000 万円を借りた世帯: 毎月{" "}
                  <span className="font-mono text-foreground">{man(st.example.pay)}</span> (借りたときは{" "}
                  {man(st.example.startPay)})、負担率 {pct(st.example.burden)}
                  {st.example.unpaid > 0.01 && `、未払利息 ${manInt(st.example.unpaid)}`}
                </p>
              )}
            </div>
          );
        })}
      </div>

      <Legend />

      {chartSeries.length > 0 && <TimeChart series={chartSeries} metric={metric} onMetricChange={setMetric} />}

      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold">別の町を 100 回つくって 2036 年末まで回した平均</h3>
            <p className="text-xs text-muted">
              世帯の年収や借入額、金利の道筋のぶれは町ごとに変わります。同じ条件で 100 回試して平均を取ります。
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
                  <th className="py-1 pr-3 font-semibold">左: {policies.a.name}</th>
                  <th className="py-1 font-semibold">右: {policies.b.name}</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                <AggRow label="一度でも負担率 35% を超えた世帯" a={agg.a.everOver35Share} b={agg.b.everOver35Share} fmt={pct} />
                <AggRow label="35% 超がいちばん多かった月" a={agg.a.maxOver35 / 100} b={agg.b.maxOver35 / 100} fmt={pct} />
                <AggRow label="返済額が一度に 2 割以上増えた世帯" a={agg.a.jumpedShare} b={agg.b.jumpedShare} fmt={pct} />
                <AggRow label="未払利息が出た世帯" a={agg.a.everUnpaidShare} b={agg.b.everUnpaidShare} fmt={pct} />
                <AggRow label="2036 年末の毎月の返済 (平均)" a={agg.a.avgPayEnd} b={agg.b.avgPayEnd} fmt={man} />
                <AggRow label="2036 年末の残高 (平均)" a={agg.a.balanceAvg} b={agg.b.balanceAvg} fmt={manInt} />
                <AggRow
                  label="2036 年末の金利が続いたら、最終回に一括返済が残る世帯"
                  a={agg.a.balloonShare}
                  b={agg.b.balloonShare}
                  fmt={pct}
                />
                <AggRow label="完済までに払う利息と諸費用 (1 世帯平均)" a={agg.a.costAvg} b={agg.b.costAvg} fmt={manInt} />
              </tbody>
            </table>
            <p className="mt-2 text-xs text-muted">
              割合は 2036 年末にまだ返済中の世帯 (2011〜2026 年に借りた 240 世帯) に対するもの。
              「完済までの利息」は、借りてから 2036 年末までに実際にかかった利息に、それ以降は 2036 年末の金利がずっと続くとして足したもの。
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
  const items: { color: string; label: string; style?: CSSProperties }[] = [
    { color: "var(--series-3)", label: "返済負担率 25% 以下 (濃いほど重い)" },
    { color: "var(--series-4)", label: "25〜35%" },
    { color: "var(--series-8)", label: "35% 超 (審査の上限の目安)" },
    {
      color: "var(--series-4)",
      label: "斜線 = 未払利息がたまっている",
      style: { backgroundImage: "repeating-linear-gradient(135deg, transparent 0 3px, var(--card) 3px 5px)" },
    },
    { color: "transparent", label: "白枠 = 3 か月以内に返済額が上がった", style: { outline: "1.5px solid var(--foreground)" } },
    { color: "transparent", label: "点線の枠 = まだ借りていない", style: { outline: "1px dashed var(--border)" } },
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="凡例">
      {items.map((it) => (
        <li key={it.label} className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-sm" style={{ background: it.color, ...it.style }} aria-hidden />
          {it.label}
        </li>
      ))}
    </ul>
  );
}
