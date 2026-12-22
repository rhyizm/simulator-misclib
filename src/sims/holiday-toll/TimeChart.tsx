"use client";

import { useId, useMemo, useState } from "react";
import { DAYS, HORIZON_MIN, JAM_KM, fmtDateTime, type SeriesPoint } from "./model";

export interface ChartSeries {
  name: string;
  color: string;
  points: SeriesPoint[];
}

export type Metric = "queueKm" | "waitMin";

const W = 640;
const H = 220;
const PAD = { top: 16, right: 16, bottom: 28, left: 48 };

const LABEL: Record<Metric, { title: string; unit: string; tab: string }> = {
  queueKm: { title: "渋滞の長さ", unit: "km", tab: "渋滞の長さ" },
  waitMin: { title: "いま最後尾に着いたら何分待つか", unit: "分", tab: "待ち時間" },
};

/**
 * 1/1〜1/4 の時刻 × (渋滞の長さ | 待ち時間) の折れ線グラフ。2 つの世界を同じ軸で比べる。
 */
export function TimeChart({
  series,
  metric,
  onMetricChange,
}: {
  series: ChartSeries[];
  metric: Metric;
  onMetricChange: (m: Metric) => void;
}) {
  const id = useId();
  const [hoverT, setHoverT] = useState<number | null>(null);

  const yMax = useMemo(() => {
    let m = 0;
    for (const s of series) for (const p of s.points) m = Math.max(m, p[metric]);
    const unit = metric === "queueKm" ? 10 : 30;
    return Math.max(unit * 2, Math.ceil(m / unit) * unit);
  }, [series, metric]);

  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (t: number) => PAD.left + (t / HORIZON_MIN) * plotW;
  const y = (v: number) => PAD.top + plotH - (v / yMax) * plotH;

  const paths = series.map((s) =>
    s.points.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.t).toFixed(1)},${y(p[metric]).toFixed(1)}`).join(" "),
  );

  const yTicks = [0, yMax / 2, yMax];
  const step = series[0]?.points[1] ? series[0].points[1].t - series[0].points[0].t : 1;

  const hover =
    hoverT === null
      ? null
      : series.map((s) => {
          const idx = Math.min(s.points.length - 1, Math.round(hoverT / step));
          return s.points[idx];
        });

  const label = LABEL[metric];

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold">{label.title}</div>
        <div className="flex gap-1 text-xs" role="tablist" aria-label="指標">
          {(["queueKm", "waitMin"] as const).map((m) => (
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
              {LABEL[m].tab}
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
          const t = ((px - PAD.left) / plotW) * HORIZON_MIN;
          setHoverT(Math.max(0, Math.min(HORIZON_MIN, t)));
        }}
        onMouseLeave={() => setHoverT(null)}
      >
        <title id={`${id}-title`}>
          {label.title}の時間推移。{series.map((s) => s.name).join("と")}の比較。
        </title>
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--grid)" strokeWidth={1} />
            <text x={PAD.left - 6} y={y(v) + 4} fontSize={11} textAnchor="end" fill="var(--muted)">
              {v}
              {label.unit}
            </text>
          </g>
        ))}
        {metric === "queueKm" && (
          <g>
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y(JAM_KM)}
              y2={y(JAM_KM)}
              stroke="var(--muted)"
              strokeDasharray="2 4"
              strokeWidth={1}
            />
            <text x={W - PAD.right} y={y(JAM_KM) - 4} fontSize={10} textAnchor="end" fill="var(--muted)">
              10 km
            </text>
          </g>
        )}
        {Array.from({ length: DAYS + 1 }, (_, d) => (
          <g key={d}>
            <line
              x1={x(d * 1440)}
              x2={x(d * 1440)}
              y1={PAD.top}
              y2={PAD.top + plotH}
              stroke="var(--grid)"
              strokeWidth={1}
            />
            {d < DAYS && (
              <text x={x(d * 1440 + 720)} y={H - 8} fontSize={11} textAnchor="middle" fill="var(--muted)">
                1/{d + 1}
              </text>
            )}
          </g>
        ))}
        {series.map((s, i) => (
          <path key={s.name + i} d={paths[i]} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />
        ))}
        {hoverT !== null && hover && (
          <g>
            <line
              x1={x(hoverT)}
              x2={x(hoverT)}
              y1={PAD.top}
              y2={PAD.top + plotH}
              stroke="var(--muted)"
              strokeDasharray="3 3"
            />
            {hover.map((p, i) =>
              p ? (
                <circle key={i} cx={x(p.t)} cy={y(p[metric])} r={4} fill={series[i].color} stroke="var(--card)" strokeWidth={2} />
              ) : null,
            )}
          </g>
        )}
      </svg>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        {series.map((s, i) => (
          <span key={s.name + i} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
            <span>{s.name}</span>
            {hover && hover[i] && (
              <span className="font-mono text-muted">
                {fmtDateTime(hover[i].t)}: {hover[i][metric]} {label.unit}
              </span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}
