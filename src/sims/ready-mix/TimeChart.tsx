"use client";

import { useId, useMemo, useState } from "react";
import { DAYS_PER_YEAR, START_YEAR, dateLabel, type SeriesPoint } from "./model";

export interface ChartSeries {
  name: string;
  color: string;
  points: SeriesPoint[];
  /** 発覚した日 (なければ null) */
  detectedDay: number | null;
}

export type Metric = "fraudM3" | "fraudSites" | "tests";

const W = 640;
const H = 220;
const PAD = { top: 16, right: 16, bottom: 28, left: 52 };

const METRIC_LABEL: Record<Metric, string> = {
  fraudM3: "出荷された不正な生コンの累計",
  fraudSites: "不正な生コンを受け取った現場の数",
  tests: "強度試験の累計回数",
};
const METRIC_TAB: Record<Metric, string> = { fraudM3: "不正な量", fraudSites: "現場", tests: "試験の回数" };
const METRIC_UNIT: Record<Metric, string> = { fraudM3: "m³", fraudSites: "現場", tests: "回" };

function niceMax(v: number): number {
  if (v <= 10) return 10;
  const e = Math.pow(10, Math.floor(Math.log10(v)));
  for (const k of [1, 2, 2.5, 5, 10]) if (k * e >= v) return k * e;
  return 10 * e;
}

/** 稼働日 × 累計の折れ線。発覚した日に縦の点線を引く。 */
export function TimeChart({
  series,
  days,
  metric,
  onMetricChange,
}: {
  series: ChartSeries[];
  days: number;
  metric: Metric;
  onMetricChange: (m: Metric) => void;
}) {
  const id = useId();
  const [hoverDay, setHoverDay] = useState<number | null>(null);

  const yMax = useMemo(() => {
    let m = 0;
    for (const s of series) for (const p of s.points) m = Math.max(m, p[metric]);
    return niceMax(m);
  }, [series, metric]);

  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (d: number) => PAD.left + ((d + 1) / days) * plotW;
  const y = (v: number) => PAD.top + plotH - (v / yMax) * plotH;

  const paths = series.map((s) =>
    s.points.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.day).toFixed(1)},${y(p[metric]).toFixed(1)}`).join(" "),
  );
  const yTicks = [0, yMax / 2, yMax];
  const years = Math.round(days / DAYS_PER_YEAR);
  const xTicks = Array.from({ length: years + 1 }, (_, i) => i * DAYS_PER_YEAR - 1);
  const hover = hoverDay === null ? null : series.map((s) => s.points.find((p) => p.day === hoverDay) ?? null);
  const label = METRIC_LABEL[metric];
  const unit = METRIC_UNIT[metric];

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold">{label} の推移</div>
        <div className="flex gap-1 text-xs" role="tablist" aria-label="指標">
          {(["fraudM3", "fraudSites", "tests"] as const).map((m) => (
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
              {METRIC_TAB[m]}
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
          const d = Math.round(((px - PAD.left) / plotW) * days - 1);
          setHoverDay(Math.max(0, Math.min(days - 1, d)));
        }}
        onMouseLeave={() => setHoverDay(null)}
      >
        <title id={`${id}-title`}>
          {label}の推移。{series.map((s) => s.name).join("と")}の比較。点線は不正が見つかった日。
        </title>
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--grid)" strokeWidth={1} />
            <text x={PAD.left - 6} y={y(v) + 4} fontSize={11} textAnchor="end" fill="var(--muted)">
              {v.toLocaleString("ja-JP")}
            </text>
          </g>
        ))}
        {xTicks.map((d, i) => (
          <text key={d} x={x(d)} y={H - 8} fontSize={11} textAnchor={i === 0 ? "start" : "middle"} fill="var(--muted)">
            {START_YEAR + i}
          </text>
        ))}
        {series.map((s) =>
          s.detectedDay !== null ? (
            <line
              key={`d-${s.name}`}
              x1={x(s.detectedDay)}
              x2={x(s.detectedDay)}
              y1={PAD.top}
              y2={PAD.top + plotH}
              stroke={s.color}
              strokeDasharray="4 3"
              strokeWidth={1.5}
            />
          ) : null,
        )}
        {series.map((s, i) => (
          <path key={s.name} d={paths[i]} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />
        ))}
        {hoverDay !== null && hover && (
          <g>
            <line x1={x(hoverDay)} x2={x(hoverDay)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--muted)" strokeDasharray="3 3" />
            {hover.map((p, i) =>
              p ? <circle key={i} cx={x(p.day)} cy={y(p[metric])} r={4} fill={series[i].color} stroke="var(--card)" strokeWidth={2} /> : null,
            )}
          </g>
        )}
      </svg>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        {series.map((s, i) => (
          <span key={s.name} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
            <span>{s.name}</span>
            {hover && hover[i] && (
              <span className="font-mono text-muted">
                {dateLabel(hover[i].day)}: {hover[i][metric].toLocaleString("ja-JP")} {unit}
              </span>
            )}
          </span>
        ))}
        <span className="text-muted">点線 = 不正が見つかった日 (そこで不正は止まる)</span>
      </div>
    </div>
  );
}
