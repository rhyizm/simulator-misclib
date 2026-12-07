"use client";

import { useId, useMemo, useState } from "react";
import type { SeriesPoint } from "./model";

export interface ChartSeries {
  name: string;
  color: string;
  points: SeriesPoint[];
}

export type Metric = "outside" | "risk" | "depth";

const W = 640;
const H = 230;
const PAD = { top: 16, right: 16, bottom: 28, left: 44 };

const METRIC_LABEL: Record<Metric, string> = {
  outside: "外で水 (10 cm 以上) の中にいる人",
  risk: "命を落とすおそれ (期待値の累計)",
  depth: "水の深さ (左右で同じ)",
};

/**
 * 時間 × 指標の折れ線。背景に雨の強さを灰色の棒で描く。
 * 「水の深さ」は左右の世界で同じなので、窪地とアンダーパスの 2 本を描く。
 */
export function TimeChart({
  series,
  durationMin,
  drainCap,
  metric,
  onMetricChange,
}: {
  series: ChartSeries[];
  durationMin: number;
  drainCap: number;
  metric: Metric;
  onMetricChange: (m: Metric) => void;
}) {
  const id = useId();
  const [hoverT, setHoverT] = useState<number | null>(null);

  const lines = useMemo(() => {
    if (metric !== "depth") {
      return series.map((s) => ({
        name: s.name,
        color: s.color,
        values: s.points.map((p) => ({ t: p.t, v: metric === "risk" ? p.risk : p.outside })),
      }));
    }
    const pts = series[0]?.points ?? [];
    return [
      { name: "窪地のいちばん低い家", color: "var(--series-1)", values: pts.map((p) => ({ t: p.t, v: p.hollowCm })) },
      { name: "アンダーパスの底", color: "var(--series-7)", values: pts.map((p) => ({ t: p.t, v: p.underpassCm })) },
    ];
  }, [series, metric]);

  const yMax = useMemo(() => {
    let m = 0;
    for (const l of lines) for (const p of l.values) m = Math.max(m, p.v);
    if (metric === "risk") return Math.max(1, Math.ceil(m * 2) / 2);
    if (metric === "depth") return Math.max(100, Math.ceil(m / 50) * 50);
    return Math.max(10, Math.ceil(m / 10) * 10);
  }, [lines, metric]);

  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (t: number) => PAD.left + (t / durationMin) * plotW;
  const y = (v: number) => PAD.top + plotH - (v / yMax) * plotH;
  const rainY = (r: number) => PAD.top + plotH - (Math.min(r, 150) / 150) * plotH;

  const rainPts = series[0]?.points ?? [];
  const barW = Math.max(1, plotW / durationMin);

  const fmt = (v: number) => (metric === "risk" ? v.toFixed(2) : `${Math.round(v)}`);
  const unit = metric === "risk" ? "人" : metric === "depth" ? "cm" : "人";
  const yTicks = [0, yMax / 2, yMax];
  const xTicks = Array.from({ length: 7 }, (_, i) => (durationMin * i) / 6);

  const hover =
    hoverT === null
      ? null
      : lines.map((l) => l.values[Math.min(l.values.length - 1, Math.round(hoverT))]);
  const hoverRain = hoverT === null ? null : rainPts[Math.min(rainPts.length - 1, Math.round(hoverT))];

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold">{METRIC_LABEL[metric]} の推移</div>
        <div className="flex gap-1 text-xs" role="tablist" aria-label="指標">
          {(["outside", "risk", "depth"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={metric === m}
              onClick={() => onMetricChange(m)}
              className={`rounded-md border px-2 py-1 ${
                metric === m ? "border-accent bg-accent-soft" : "border-border text-muted hover:text-foreground"
              }`}
            >
              {m === "outside" ? "水の中の人" : m === "risk" ? "命の危険" : "水の深さ"}
            </button>
          ))}
        </div>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full"
        role="img"
        aria-labelledby={`${id}-title`}
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const px = ((e.clientX - rect.left) / rect.width) * W;
          const t = ((px - PAD.left) / plotW) * durationMin;
          setHoverT(Math.max(0, Math.min(durationMin, t)));
        }}
        onMouseLeave={() => setHoverT(null)}
      >
        <title id={`${id}-title`}>
          {METRIC_LABEL[metric]}の時間推移。{lines.map((l) => l.name).join("と")}。背景の灰色の棒は雨の強さ。
        </title>
        {rainPts.map((p) => (
          <rect
            key={p.t}
            x={x(p.t)}
            y={rainY(p.rain)}
            width={barW}
            height={PAD.top + plotH - rainY(p.rain)}
            fill={p.rain > drainCap ? "var(--muted)" : "var(--grid)"}
            opacity={0.35}
          />
        ))}
        <line
          x1={PAD.left}
          x2={W - PAD.right}
          y1={rainY(drainCap)}
          y2={rainY(drainCap)}
          stroke="var(--muted)"
          strokeDasharray="2 4"
          strokeWidth={1}
        />
        <text x={W - PAD.right} y={rainY(drainCap) - 4} fontSize={10} textAnchor="end" fill="var(--muted)">
          下水道の能力 {drainCap} mm/時
        </text>
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--grid)" strokeWidth={1} />
            <text x={PAD.left - 6} y={y(v) + 4} fontSize={11} textAnchor="end" fill="var(--muted)">
              {metric === "risk" ? v.toFixed(1) : v}
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={t} x={x(t)} y={H - 8} fontSize={11} textAnchor="middle" fill="var(--muted)">
            {Math.round(t)}分
          </text>
        ))}
        {lines.map((l) => (
          <path
            key={l.name}
            d={l.values.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ")}
            fill="none"
            stroke={l.color}
            strokeWidth={2}
            strokeLinejoin="round"
          />
        ))}
        {hoverT !== null && hover && (
          <g>
            <line x1={x(hoverT)} x2={x(hoverT)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--muted)" strokeDasharray="3 3" />
            {hover.map((p, i) =>
              p ? <circle key={i} cx={x(p.t)} cy={y(p.v)} r={4} fill={lines[i].color} stroke="var(--card)" strokeWidth={2} /> : null,
            )}
          </g>
        )}
      </svg>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        {lines.map((l, i) => (
          <span key={l.name} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: l.color }} aria-hidden />
            <span>{l.name}</span>
            {hover && hover[i] && (
              <span className="font-mono text-muted">
                {hover[i].t}分: {fmt(hover[i].v)} {unit}
              </span>
            )}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5 text-muted">
          <span className="inline-block h-2.5 w-2.5 rounded-sm bg-[var(--muted)] opacity-50" aria-hidden />
          雨の強さ (上端 150 mm/時)
          {hoverRain && <span className="font-mono">{Math.round(hoverRain.rain)} mm/時</span>}
        </span>
      </div>
    </div>
  );
}
