"use client";

import { useId, useMemo, useState } from "react";
import type { SeriesPoint } from "./model";

export interface ChartSeries {
  name: string;
  color: string;
  points: SeriesPoint[];
}

export type Metric = "coverTracks" | "coverPax" | "deathRate" | "cumDeathsExp";

const METRIC_LABEL: Record<Metric, string> = {
  coverTracks: "整備率 (番線ベース、%)",
  coverPax: "ドアのある番線を使う人の割合 (%)",
  deathRate: "ホームの事故で亡くなる人の見込み (人 / 年)",
  cumDeathsExp: "ホームの事故で亡くなった人の累計 (見込み、人)",
};

const METRIC_TAB: Record<Metric, string> = {
  coverTracks: "整備率",
  coverPax: "使う人の割合",
  deathRate: "死者 / 年",
  cumDeathsExp: "死者の累計",
};

const W = 640;
const H = 230;
const PAD = { top: 16, right: 16, bottom: 28, left: 44 };

/**
 * 20 年間 × 指標の折れ線グラフ。2 つの世界を同じ軸で比べる。
 * 死者は乱数の当たり外れを除いた期待値で描く。
 */
export function TimeChart({
  series,
  months,
  startYear,
  metric,
  onMetricChange,
}: {
  series: ChartSeries[];
  months: number;
  startYear: number;
  metric: Metric;
  onMetricChange: (m: Metric) => void;
}) {
  const id = useId();
  const [hoverM, setHoverM] = useState<number | null>(null);

  const yMax = useMemo(() => {
    if (metric === "coverTracks" || metric === "coverPax") return 100;
    let m = 0;
    for (const s of series) for (const p of s.points) m = Math.max(m, p[metric]);
    const unit = metric === "deathRate" ? 2 : 10;
    return Math.max(unit, Math.ceil(m / unit) * unit);
  }, [series, metric]);

  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (m: number) => PAD.left + (m / months) * plotW;
  const y = (v: number) => PAD.top + plotH - (v / yMax) * plotH;

  const paths = series.map((s) =>
    s.points.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.m).toFixed(1)},${y(p[metric]).toFixed(1)}`).join(" "),
  );

  const yTicks = [0, yMax / 2, yMax];
  const xTicks = Array.from({ length: Math.floor(months / 60) + 1 }, (_, i) => i * 60);

  const hover =
    hoverM === null ? null : series.map((s) => s.points[Math.min(s.points.length - 1, Math.round(hoverM))]);

  const fmtV = (v: number) =>
    metric === "coverTracks" || metric === "coverPax"
      ? `${v.toFixed(0)}%`
      : metric === "deathRate"
        ? `${v.toFixed(1)} 人/年`
        : `${v.toFixed(1)} 人`;

  const fmtM = (m: number) => {
    const y0 = startYear + Math.floor((m + 3) / 12);
    const mo = ((m + 3) % 12) + 1;
    return `${y0}/${mo}`;
  };

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold">{METRIC_LABEL[metric]}</div>
        <div className="flex flex-wrap gap-1 text-xs" role="tablist" aria-label="指標">
          {(["coverTracks", "coverPax", "deathRate", "cumDeathsExp"] as const).map((m) => (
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
          const pxv = ((e.clientX - rect.left) / rect.width) * W;
          const m = ((pxv - PAD.left) / plotW) * months;
          setHoverM(Math.max(0, Math.min(months, m)));
        }}
        onMouseLeave={() => setHoverM(null)}
      >
        <title id={`${id}-title`}>
          {METRIC_LABEL[metric]}の 20 年間の推移。{series.map((s) => s.name).join("と")}の比較。
        </title>
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--grid)" strokeWidth={1} />
            <text x={PAD.left - 6} y={y(v) + 4} fontSize={11} textAnchor="end" fill="var(--muted)">
              {Number.isInteger(v) ? v : v.toFixed(1)}
            </text>
          </g>
        ))}
        {xTicks.map((m) => (
          <text key={m} x={x(m)} y={H - 8} fontSize={11} textAnchor="middle" fill="var(--muted)">
            {startYear + m / 12}年
          </text>
        ))}
        {series.map((s, i) => (
          <path key={s.name + i} d={paths[i]} fill="none" stroke={s.color} strokeWidth={1.8} strokeLinejoin="round" />
        ))}
        {hoverM !== null && hover && (
          <g>
            <line
              x1={x(hoverM)}
              x2={x(hoverM)}
              y1={PAD.top}
              y2={PAD.top + plotH}
              stroke="var(--muted)"
              strokeDasharray="3 3"
            />
            {hover.map((p, i) =>
              p ? (
                <circle key={i} cx={x(p.m)} cy={y(p[metric])} r={4} fill={series[i].color} stroke="var(--card)" strokeWidth={2} />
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
                {fmtM(hover[i].m)}: {fmtV(hover[i][metric])}
              </span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}
