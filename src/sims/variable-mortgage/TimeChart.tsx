"use client";

import { useId, useMemo, useState } from "react";
import { WINDOW_END, WINDOW_START, fmtYm, yearOf, type SeriesPoint } from "./model";

export interface ChartSeries {
  name: string;
  color: string;
  points: SeriesPoint[];
}

export type Metric = "over35" | "avgPay" | "unpaid" | "example" | "rate";

const W = 640;
const H = 220;
const PAD = { top: 16, right: 16, bottom: 28, left: 52 };

const LABEL: Record<Metric, { title: string; unit: string; tab: string; step: number; digits: number }> = {
  over35: { title: "返済負担率が 35% を超えている世帯の割合", unit: "%", tab: "負担率 35% 超", step: 5, digits: 1 },
  avgPay: { title: "毎月の返済額の平均", unit: "万円", tab: "毎月の返済", step: 2, digits: 2 },
  unpaid: { title: "未払利息がたまっている世帯の数 (240 世帯中)", unit: "世帯", tab: "未払利息", step: 20, digits: 0 },
  example: {
    title: "2021 年 4 月に 4,000 万円を借りた世帯 (年収 600 万円) の毎月の返済額",
    unit: "万円",
    tab: "ある 1 世帯",
    step: 2,
    digits: 2,
  },
  rate: { title: "適用金利の平均 (点線は政策金利)", unit: "%", tab: "金利", step: 1, digits: 2 },
};

const SPAN = WINDOW_END - WINDOW_START;

/**
 * 月 × 指標の折れ線グラフ。2 つの世界を同じ軸で比べる。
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
  const [hoverM, setHoverM] = useState<number | null>(null);
  const label = LABEL[metric];

  const { yMin, yMax } = useMemo(() => {
    let lo = Infinity;
    let hi = 0;
    for (const s of series)
      for (const p of s.points) {
        hi = Math.max(hi, p[metric], metric === "rate" ? p.policy : 0);
        lo = Math.min(lo, p[metric]);
      }
    const st = label.step;
    const max = Math.max(st * 2, Math.ceil(hi / st) * st);
    const min = metric === "avgPay" || metric === "example" ? Math.max(0, Math.floor(lo / st) * st - st) : 0;
    return { yMin: Number.isFinite(min) ? min : 0, yMax: max };
  }, [series, metric, label.step]);

  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (m: number) => PAD.left + ((m - WINDOW_START) / SPAN) * plotW;
  const y = (v: number) => PAD.top + plotH - ((v - yMin) / (yMax - yMin)) * plotH;

  const path = (pts: SeriesPoint[], key: keyof SeriesPoint) =>
    pts.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.m).toFixed(1)},${y(p[key]).toFixed(1)}`).join(" ");

  const yTicks = [yMin, (yMin + yMax) / 2, yMax];
  const xTicks: number[] = [];
  for (let yr = yearOf(WINDOW_START); yr <= yearOf(WINDOW_END); yr += 2) xTicks.push((yr - 2000) * 12);

  const hover =
    hoverM === null ? null : series.map((s) => s.points.find((p) => p.m === hoverM) ?? s.points[s.points.length - 1]);

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold">{label.title}</div>
        <div className="flex flex-wrap gap-1 text-xs" role="tablist" aria-label="指標">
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
          const m = Math.round(WINDOW_START + ((px - PAD.left) / plotW) * SPAN);
          setHoverM(Math.max(WINDOW_START, Math.min(WINDOW_END, m)));
        }}
        onMouseLeave={() => setHoverM(null)}
      >
        <title id={`${id}-title`}>
          {label.title}の推移。{series.map((s) => s.name).join("と")}の比較。
        </title>
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--grid)" strokeWidth={1} />
            <text x={PAD.left - 6} y={y(v) + 4} fontSize={11} textAnchor="end" fill="var(--muted)">
              {Number(v.toFixed(label.digits === 0 ? 0 : 1))}
              {label.unit}
            </text>
          </g>
        ))}
        {xTicks.map((m) => (
          <text key={m} x={x(m)} y={H - 8} fontSize={11} textAnchor="middle" fill="var(--muted)">
            {yearOf(m)}
          </text>
        ))}
        {metric === "rate" && series[0] && (
          <path d={path(series[0].points, "policy")} fill="none" stroke="var(--muted)" strokeWidth={1.5} strokeDasharray="4 3" />
        )}
        {series.map((s, i) => (
          <path key={s.name + i} d={path(s.points, metric)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />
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
          <span key={s.name + i} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
            <span>{s.name}</span>
            {hover && hover[i] && (
              <span className="font-mono text-muted">
                {fmtYm(hover[i].m)}: {hover[i][metric].toFixed(label.digits)} {label.unit}
              </span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}
