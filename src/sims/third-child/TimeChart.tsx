"use client";

import { useId, useMemo, useState } from "react";
import { START_AGE, YEARS, type SeriesPoint } from "./model";
import { yearLabel } from "./render";

export interface ChartSeries {
  name: string;
  color: string;
  points: SeriesPoint[];
}

export type Metric = "births" | "extra";

const W = 640;
const H = 220;
const PAD = { top: 16, right: 16, bottom: 28, left: 40 };

/**
 * 年 × (その年に生まれた子ども | 方針で増えた子どもの累計) の折れ線グラフ。
 * 「生まれた子ども」では、いまの制度のままの影を灰色の点線で重ねる (2 つの世界で同じ)。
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

  // その年の値は、年の終わりの点に入っている。年の真ん中に置いて描く
  const pointsOf = (pts: SeriesPoint[], key: "births" | "baseBirths" | "extra") =>
    pts
      .filter((p) => key === "extra" || p.t > 0)
      .map((p) => ({ t: key === "extra" ? p.t : p.t - 0.5, v: p[key] }));

  const [yMin, yMax] = useMemo(() => {
    let lo = 0;
    let hi = 0;
    for (const s of series) {
      for (const p of s.points) {
        if (metric === "births") hi = Math.max(hi, p.births, p.baseBirths);
        else {
          hi = Math.max(hi, p.extra);
          lo = Math.min(lo, p.extra);
        }
      }
    }
    const step = metric === "births" ? 10 : 5;
    return [Math.floor(lo / step) * step, Math.max(step, Math.ceil(hi / step) * step)];
  }, [series, metric]);

  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (t: number) => PAD.left + (t / YEARS) * plotW;
  const y = (v: number) => PAD.top + plotH - ((v - yMin) / (yMax - yMin)) * plotH;
  const path = (pts: { t: number; v: number }[]) =>
    pts.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");

  const key = metric === "births" ? "births" : "extra";
  const lines = series.map((s) => pointsOf(s.points, key));
  const baseLine = metric === "births" && series.length > 0 ? pointsOf(series[0].points, "baseBirths") : null;

  const yTicks = [yMin, (yMin + yMax) / 2, yMax];
  const xTicks = [0, 5, 10, 15, 20, 25];

  const hover =
    hoverT === null
      ? null
      : lines.map((pts) => {
          let best = pts[0];
          for (const p of pts) if (Math.abs(p.t - hoverT) < Math.abs(best.t - hoverT)) best = p;
          return best;
        });

  const metricLabel = metric === "births" ? "その年に生まれた子ども (400 人の女性から)" : "いまの制度と比べて増えた子どもの累計";

  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold">{metricLabel}</div>
        <div className="flex gap-1 text-xs" role="tablist" aria-label="指標">
          {(["births", "extra"] as const).map((m) => (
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
              {m === "births" ? "年ごとの出生" : "増えた子の累計"}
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
          const t = ((px - PAD.left) / plotW) * YEARS;
          setHoverT(Math.max(0, Math.min(YEARS, t)));
        }}
        onMouseLeave={() => setHoverT(null)}
      >
        <title id={`${id}-title`}>
          {metricLabel}の推移。{series.map((s) => s.name).join("と")}の比較。
        </title>
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--grid)" strokeWidth={1} />
            <text x={PAD.left - 6} y={y(v) + 4} fontSize={11} textAnchor="end" fill="var(--muted)">
              {Math.round(v)}
            </text>
          </g>
        ))}
        {metric === "extra" && yMin < 0 && (
          <line x1={PAD.left} x2={W - PAD.right} y1={y(0)} y2={y(0)} stroke="var(--muted)" strokeDasharray="2 4" />
        )}
        {xTicks.map((t) => (
          <text key={t} x={x(t)} y={H - 8} fontSize={11} textAnchor="middle" fill="var(--muted)">
            {t === 25 ? "45 歳" : `${START_AGE + t} 歳`}
          </text>
        ))}
        {baseLine && baseLine.length > 0 && (
          <path d={path(baseLine)} fill="none" stroke="var(--muted)" strokeWidth={1.5} strokeDasharray="4 3" />
        )}
        {series.map((s, i) => (
          <path key={s.name + i} d={path(lines[i])} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />
        ))}
        {hoverT !== null && hover && (
          <g>
            <line x1={x(hoverT)} x2={x(hoverT)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--muted)" strokeDasharray="3 3" />
            {hover.map((p, i) =>
              p ? <circle key={i} cx={x(p.t)} cy={y(p.v)} r={4} fill={series[i].color} stroke="var(--card)" strokeWidth={2} /> : null,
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
                {yearLabel(Math.min(hover[i].t, 24.99))}: {Math.round(hover[i].v)} 人
              </span>
            )}
          </span>
        ))}
        {baseLine && (
          <span className="inline-flex items-center gap-1.5 text-muted">
            <span className="inline-block h-0 w-4 border-t-2 border-dashed border-current" aria-hidden />
            いまの制度のまま
          </span>
        )}
      </div>
    </div>
  );
}
