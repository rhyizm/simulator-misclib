"use client";

import { useId, useMemo, useState } from "react";
import { fmtClock, type SeriesPoint } from "./model";

export interface ChartSeries {
  name: string;
  color: string;
  points: SeriesPoint[];
}

export type Metric = "trapped" | "depth";

const W = 640;
const H = 220;
const PAD = { top: 16, right: 16, bottom: 28, left: 52 };

const LABEL: Record<Metric, { title: string; unit: string; tab: string; step: number }> = {
  trapped: { title: "立ち往生で止まっている台数", unit: "台", tab: "止まっている台数", step: 100 },
  depth: { title: "路面に残っている雪の深さ", unit: "cm", tab: "路面の雪", step: 5 },
};

/**
 * 時刻 × (止まっている台数 | 路面の雪) の折れ線グラフ。2 つの世界を同じ軸で比べる。
 * 通行止めの時間帯は、グラフの下に世界ごとの帯で示す。
 */
export function TimeChart({
  series,
  hours,
  metric,
  onMetricChange,
}: {
  series: ChartSeries[];
  hours: number;
  metric: Metric;
  onMetricChange: (m: Metric) => void;
}) {
  const id = useId();
  const [hoverT, setHoverT] = useState<number | null>(null);
  const durationSec = hours * 3600;
  const label = LABEL[metric];

  const yMax = useMemo(() => {
    let m = 0;
    for (const s of series) for (const p of s.points) m = Math.max(m, p[metric]);
    return Math.max(label.step * 2, Math.ceil(m / label.step) * label.step);
  }, [series, metric, label.step]);

  const bandH = 5;
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom - series.length * (bandH + 2) - 8;
  const x = (t: number) => PAD.left + (t / durationSec) * plotW;
  const y = (v: number) => PAD.top + plotH - (v / yMax) * plotH;

  const paths = series.map((s) =>
    s.points.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.t).toFixed(1)},${y(p[metric]).toFixed(1)}`).join(" "),
  );

  const yTicks = [0, yMax / 2, yMax];
  const xTicks = Array.from({ length: Math.floor(hours / 6) + 1 }, (_, i) => i * 6 * 3600);
  const step = series[0]?.points[1] ? series[0].points[1].t - series[0].points[0].t : 1;

  const hover =
    hoverT === null
      ? null
      : series.map((s) => {
          const idx = Math.min(s.points.length - 1, Math.round(hoverT / step));
          return s.points[idx];
        });

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold">{label.title}</div>
        <div className="flex gap-1 text-xs" role="tablist" aria-label="指標">
          {(["trapped", "depth"] as const).map((m) => (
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
          const t = ((px - PAD.left) / plotW) * durationSec;
          setHoverT(Math.max(0, Math.min(durationSec, t)));
        }}
        onMouseLeave={() => setHoverT(null)}
      >
        <title id={`${id}-title`}>
          {label.title}の時間推移と通行止めの時間帯。{series.map((s) => s.name).join("と")}の比較。
        </title>
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--grid)" strokeWidth={1} />
            <text x={PAD.left - 6} y={y(v) + 4} fontSize={11} textAnchor="end" fill="var(--muted)">
              {Math.round(v).toLocaleString()}
              {label.unit}
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={t} x={x(t)} y={H - 8} fontSize={11} textAnchor="middle" fill="var(--muted)">
            {`${(12 + t / 3600) % 24}時`}
          </text>
        ))}
        {series.map((s, i) => (
          <path key={s.name + i} d={paths[i]} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />
        ))}
        {/* 通行止めの帯 */}
        {series.map((s, i) => {
          const by = PAD.top + plotH + 10 + i * (bandH + 2);
          return (
            <g key={`band-${i}`}>
              <rect x={PAD.left} y={by} width={plotW} height={bandH} fill="var(--grid)" />
              {s.points.map((p, j) =>
                p.closed && j > 0 ? (
                  <rect
                    key={j}
                    x={x(s.points[j - 1].t)}
                    y={by}
                    width={Math.max(0.5, x(p.t) - x(s.points[j - 1].t))}
                    height={bandH}
                    fill={s.color}
                  />
                ) : null,
              )}
            </g>
          );
        })}
        <text x={PAD.left - 6} y={PAD.top + plotH + 10 + bandH + 2} fontSize={9} textAnchor="end" fill="var(--muted)">
          通行止め
        </text>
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
                {fmtClock(hover[i].t)}: {hover[i][metric].toLocaleString()} {label.unit}
                {hover[i].closed ? " (通行止め)" : ""}
              </span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}
