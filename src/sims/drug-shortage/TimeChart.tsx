"use client";

import { useId, useMemo, useState } from "react";
import { shortDate, type SeriesPoint, type SimParams } from "./model";

export interface ChartSeries {
  name: string;
  color: string;
  points: SeriesPoint[];
}

export type Metric = "shortDrugs" | "limitedPct" | "priceIdx" | "products" | "spendCum";

const W = 640;
const H = 220;
const PAD = { top: 16, right: 16, bottom: 28, left: 40 };

const METRIC_LABEL: Record<Metric, string> = {
  shortDrugs: "品薄の薬の数 (12 種類のうち)",
  limitedPct: "限定出荷・供給停止の品目の割合",
  priceIdx: "平均薬価 (実線) と平均原価 (点線)",
  products: "作っている品目の数",
  spendCum: "薬剤費の累計 (据え置きの 1 か月分 = 1)",
};
const METRIC_TAB: Record<Metric, string> = {
  shortDrugs: "品薄",
  limitedPct: "限定出荷",
  priceIdx: "薬価と原価",
  products: "品目数",
  spendCum: "薬剤費",
};
const METRIC_UNIT: Record<Metric, string> = {
  shortDrugs: "種類",
  limitedPct: "%",
  priceIdx: "",
  products: "品目",
  spendCum: "",
};

/** 月 × 指標の折れ線グラフ。4 月 (薬価改定) に縦の目盛りを引く。 */
export function TimeChart({
  series,
  params,
  metric,
  onMetricChange,
}: {
  series: ChartSeries[];
  params: SimParams;
  metric: Metric;
  onMetricChange: (m: Metric) => void;
}) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const months = params.months;

  const [yMin, yMax] = useMemo(() => {
    let lo = Infinity;
    let hi = 0;
    for (const s of series)
      for (const p of s.points) {
        hi = Math.max(hi, p[metric]);
        lo = Math.min(lo, p[metric]);
        if (metric === "priceIdx") {
          hi = Math.max(hi, p.costIdx);
          lo = Math.min(lo, p.costIdx);
        }
      }
    if (metric === "shortDrugs") return [0, Math.max(4, Math.ceil(hi / 2) * 2)];
    if (metric === "limitedPct") return [0, Math.max(20, Math.ceil(hi / 10) * 10)];
    if (metric === "priceIdx") return [Math.max(0, Math.floor(lo / 10) * 10 - 10), Math.max(110, Math.ceil(hi / 10) * 10)];
    if (metric === "products") return [0, Math.max(10, Math.ceil(hi / 10) * 10)];
    return [0, Math.max(12, Math.ceil(hi / 20) * 20)];
  }, [series, metric]);

  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (m: number) => PAD.left + (m / months) * plotW;
  const y = (v: number) => PAD.top + plotH - ((v - yMin) / (yMax - yMin)) * plotH;

  const path = (pts: SeriesPoint[], key: keyof SeriesPoint) =>
    pts.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.month).toFixed(1)},${y(p[key]).toFixed(1)}`).join(" ");

  const yTicks = [yMin, (yMin + yMax) / 2, yMax];
  // 4 月 = 改定。最初の月が 4 月なので 12 か月ごと
  const aprils = Array.from({ length: Math.floor(months / 12) + 1 }, (_, i) => i * 12).filter((m) => m <= months);
  const xTicks = aprils.filter((_, i) => i % 2 === 0);

  const hv = hover === null ? null : series.map((s) => s.points.find((p) => p.month === hover) ?? null);
  const unit = METRIC_UNIT[metric];
  const fmt = (v: number) => (metric === "limitedPct" || metric === "spendCum" ? v.toFixed(1) : v.toFixed(0));

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold">{METRIC_LABEL[metric]} の推移</div>
        <div className="flex flex-wrap gap-1 text-xs" role="tablist" aria-label="指標">
          {(Object.keys(METRIC_TAB) as Metric[]).map((m) => (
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
          const m = Math.round(((px - PAD.left) / plotW) * months);
          setHover(Math.max(0, Math.min(months, m)));
        }}
        onMouseLeave={() => setHover(null)}
      >
        <title id={`${id}-title`}>
          {METRIC_LABEL[metric]}の月ごとの推移。{series.map((s) => s.name).join("と")}の比較。
        </title>
        {aprils.map((m) => (
          <line key={m} x1={x(m)} x2={x(m)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--grid)" strokeWidth={1} />
        ))}
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--grid)" strokeWidth={1} />
            <text x={PAD.left - 6} y={y(v) + 4} fontSize={11} textAnchor="end" fill="var(--muted)">
              {Number.isInteger(v) ? v : v.toFixed(1)}
            </text>
          </g>
        ))}
        {xTicks.map((m) => (
          <text key={m} x={x(m)} y={H - 8} fontSize={11} textAnchor={m >= months ? "end" : "middle"} fill="var(--muted)">
            {shortDate(params, m)}
          </text>
        ))}
        {metric === "priceIdx" &&
          series.map((s) => (
            <path
              key={`${s.name}-cost`}
              d={path(s.points, "costIdx")}
              fill="none"
              stroke={s.color}
              strokeWidth={1.5}
              strokeDasharray="4 3"
              opacity={0.8}
            />
          ))}
        {series.map((s) => (
          <path key={s.name} d={path(s.points, metric)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />
        ))}
        {hover !== null && hv && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--muted)" strokeDasharray="3 3" />
            {hv.map((p, i) =>
              p ? (
                <circle key={i} cx={x(p.month)} cy={y(p[metric])} r={4} fill={series[i].color} stroke="var(--card)" strokeWidth={2} />
              ) : null,
            )}
          </g>
        )}
      </svg>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        {series.map((s, i) => (
          <span key={s.name} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
            <span>{s.name}</span>
            {hv && hv[i] && (
              <span className="font-mono text-muted">
                {shortDate(params, hv[i].month)}: {fmt(hv[i][metric])}
                {unit && ` ${unit}`}
                {metric === "priceIdx" && ` / 原価 ${hv[i].costIdx.toFixed(0)}`}
              </span>
            )}
          </span>
        ))}
        <span className="text-muted">縦の線 = 4 月 (薬価改定の月)</span>
      </div>
    </div>
  );
}
