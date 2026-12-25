"use client";

import { useId, useMemo, useState } from "react";
import { dayKindOf, shortDate, type SeriesPoint, type SimParams } from "./model";

export interface ChartSeries {
  name: string;
  color: string;
  points: SeriesPoint[];
}

export type Metric = "sick" | "closed" | "cum";

const W = 640;
const H = 220;
const PAD = { top: 16, right: 16, bottom: 28, left: 40 };

const METRIC_LABEL: Record<Metric, string> = {
  sick: "インフルで欠席している子",
  closed: "閉鎖中のクラス",
  cum: "かかった子の累計",
};
const METRIC_TAB: Record<Metric, string> = { sick: "欠席", closed: "閉鎖", cum: "累計" };
const METRIC_UNIT: Record<Metric, string> = { sick: "人", closed: "クラス", cum: "人" };

/**
 * 日付 × (欠席 | 閉鎖中のクラス | 累計) の折れ線グラフ。
 * 学校のない日 (土日・祝日・長期休み) は背景を薄く塗る。
 */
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
  const [hoverDay, setHoverDay] = useState<number | null>(null);
  const days = params.days;

  const yMax = useMemo(() => {
    let m = 0;
    for (const s of series) for (const p of s.points) m = Math.max(m, p[metric]);
    if (metric === "closed") return Math.max(4, Math.ceil(m / 2) * 2);
    return Math.max(10, Math.ceil(m / 10) * 10);
  }, [series, metric]);

  const offDays = useMemo(() => {
    const set = new Set(params.holidays);
    const out: number[] = [];
    for (let d = 0; d < days; d++) if (dayKindOf(params, d, set) !== "school") out.push(d);
    return out;
  }, [params, days]);

  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  // 点は「その日の終わり」。-1 (はじまる前) を左端に置く
  const x = (d: number) => PAD.left + ((d + 1) / days) * plotW;
  const y = (v: number) => PAD.top + plotH - (v / yMax) * plotH;

  const paths = series.map((s) =>
    s.points.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.day).toFixed(1)},${y(p[metric]).toFixed(1)}`).join(" "),
  );

  const yTicks = [0, yMax / 2, yMax];
  const xTicks = Array.from({ length: 5 }, (_, i) => Math.round(((days - 1) * i) / 4));

  const hover =
    hoverDay === null ? null : series.map((s) => s.points.find((p) => p.day === hoverDay) ?? null);

  const label = METRIC_LABEL[metric];
  const unit = METRIC_UNIT[metric];

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold">{label} の推移</div>
        <div className="flex gap-1 text-xs" role="tablist" aria-label="指標">
          {(["sick", "closed", "cum"] as const).map((m) => (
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
          {label}の日ごとの推移。{series.map((s) => s.name).join("と")}の比較。
        </title>
        {offDays.map((d) => (
          <rect key={d} x={x(d - 1)} y={PAD.top} width={plotW / days} height={plotH} fill="var(--grid)" />
        ))}
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--grid)" strokeWidth={1} />
            <text x={PAD.left - 6} y={y(v) + 4} fontSize={11} textAnchor="end" fill="var(--muted)">
              {v}
            </text>
          </g>
        ))}
        {xTicks.map((d) => (
          <text key={d} x={x(d)} y={H - 8} fontSize={11} textAnchor="middle" fill="var(--muted)">
            {shortDate(params, d)}
          </text>
        ))}
        {series.map((s, i) => (
          <path key={s.name} d={paths[i]} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />
        ))}
        {hoverDay !== null && hover && (
          <g>
            <line
              x1={x(hoverDay)}
              x2={x(hoverDay)}
              y1={PAD.top}
              y2={PAD.top + plotH}
              stroke="var(--muted)"
              strokeDasharray="3 3"
            />
            {hover.map((p, i) =>
              p ? (
                <circle key={i} cx={x(p.day)} cy={y(p[metric])} r={4} fill={series[i].color} stroke="var(--card)" strokeWidth={2} />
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
            {hover && hover[i] && (
              <span className="font-mono text-muted">
                {shortDate(params, hover[i].day)}: {hover[i][metric]} {unit}
              </span>
            )}
          </span>
        ))}
        <span className="text-muted">灰色の帯 = 学校のない日</span>
      </div>
    </div>
  );
}
