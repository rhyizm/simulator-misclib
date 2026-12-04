"use client";

import { useId, useMemo, useState } from "react";
import type { SeriesPoint } from "./model";

export interface ChartSeries {
  name: string;
  color: string;
  points: SeriesPoint[];
}

export type Metric = "expDeaths" | "contacts" | "doors";

const W = 640;
const H = 220;
const PAD = { top: 16, right: 16, bottom: 28, left: 44 };

const LABEL: Record<Metric, { title: string; tab: string; unit: string; digits: number }> = {
  expDeaths: { title: "1 年に亡くなる人の見込み", tab: "死亡の見込み", unit: "人/年", digits: 2 },
  contacts: { title: "列車との接触 (累計)", tab: "接触の累計", unit: "件", digits: 0 },
  doors: { title: "ホームドアのある番線", tab: "番線の数", unit: "番線", digits: 0 },
};

/**
 * 10 年間 (月) × 指標の折れ線グラフ。左右の世界を同じ軸で比べる。
 */
export function TimeChart({
  series,
  months,
  metric,
  onMetricChange,
}: {
  series: ChartSeries[];
  months: number;
  metric: Metric;
  onMetricChange: (m: Metric) => void;
}) {
  const id = useId();
  const [hoverM, setHoverM] = useState<number | null>(null);
  const info = LABEL[metric];

  const yMax = useMemo(() => {
    let m = 0;
    for (const s of series) for (const p of s.points) m = Math.max(m, p[metric]);
    if (metric === "expDeaths") return Math.max(0.5, Math.ceil(m * 2) / 2);
    return Math.max(10, Math.ceil(m / 10) * 10);
  }, [series, metric]);

  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (m: number) => PAD.left + (m / months) * plotW;
  const y = (v: number) => PAD.top + plotH - (v / yMax) * plotH;

  const paths = series.map((s) =>
    s.points.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.m).toFixed(1)},${y(p[metric]).toFixed(1)}`).join(" "),
  );

  const yTicks = [0, yMax / 2, yMax];
  const xTicks = Array.from({ length: months / 24 + 1 }, (_, i) => i * 24);

  const hover =
    hoverM === null ? null : series.map((s) => s.points[Math.min(s.points.length - 1, Math.round(hoverM))]);

  const fmt = (v: number) => (info.digits > 0 ? v.toFixed(info.digits) : String(Math.round(v)));

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold">{info.title} の推移</div>
        <div className="flex gap-1 text-xs" role="tablist" aria-label="指標">
          {(Object.keys(LABEL) as Metric[]).map((m) => (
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
          const m = ((px - PAD.left) / plotW) * months;
          setHoverM(Math.max(0, Math.min(months, m)));
        }}
        onMouseLeave={() => setHoverM(null)}
      >
        <title id={`${id}-title`}>
          {info.title}の 10 年間の推移。{series.map((s) => s.name).join("と")}の比較。
        </title>
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--grid)" strokeWidth={1} />
            <text x={PAD.left - 6} y={y(v) + 4} fontSize={11} textAnchor="end" fill="var(--muted)">
              {metric === "expDeaths" ? v.toFixed(2) : v}
            </text>
          </g>
        ))}
        {xTicks.map((m) => (
          <text key={m} x={x(m)} y={H - 8} fontSize={11} textAnchor="middle" fill="var(--muted)">
            {2027 + m / 12}
          </text>
        ))}
        {series.map((s, i) => (
          <path key={s.name} d={paths[i]} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />
        ))}
        {hoverM !== null && hover && (
          <g>
            <line x1={x(hoverM)} x2={x(hoverM)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--muted)" strokeDasharray="3 3" />
            {hover.map((p, i) =>
              p ? <circle key={i} cx={x(p.m)} cy={y(p[metric])} r={4} fill={series[i].color} stroke="var(--card)" strokeWidth={2} /> : null,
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
                {2027 + Math.floor(hover[i].m / 12)} 年度: {fmt(hover[i][metric])} {info.unit}
              </span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}
