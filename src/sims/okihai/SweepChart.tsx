"use client";

import { useId } from "react";
import type { SweepPoint } from "./model";

export interface SweepSeries {
  name: string;
  color: string;
  points: SweepPoint[];
}

export type SweepMetric = "redeliveryRate" | "workMin" | "troublePer10k";

const W = 640;
const H = 240;
const PAD = { top: 16, right: 16, bottom: 32, left: 48 };

const META: Record<SweepMetric, { label: string; fmt: (v: number) => string; tick: (v: number) => string }> = {
  redeliveryRate: { label: "再配達率", fmt: (v) => `${(v * 100).toFixed(1)}%`, tick: (v) => `${Math.round(v * 100)}%` },
  workMin: { label: "ドライバーの仕事時間", fmt: (v) => `${(v / 60).toFixed(1)} 時間`, tick: (v) => `${(v / 60).toFixed(0)}h` },
  troublePer10k: {
    label: "置き配の事故 (1 万個あたり)",
    fmt: (v) => `${v.toFixed(1)} 件`,
    tick: (v) => `${Math.round(v)}`,
  },
};

/**
 * 多様な受取方法を選ぶ世帯の割合 (横軸) × 指標 (縦軸)。
 */
export function SweepChart({
  series,
  currentShare,
  metric,
}: {
  series: SweepSeries[];
  currentShare: number;
  metric: SweepMetric;
}) {
  const id = useId();
  const meta = META[metric];
  let lo = Infinity;
  let hi = 0;
  for (const s of series)
    for (const p of s.points) {
      lo = Math.min(lo, p[metric]);
      hi = Math.max(hi, p[metric]);
    }
  let yMin = 0;
  let yMax: number;
  if (metric === "redeliveryRate") yMax = Math.max(0.05, Math.ceil(hi * 20) / 20);
  else if (metric === "workMin") {
    yMin = Math.floor(lo / 60) * 60;
    yMax = Math.max(yMin + 60, Math.ceil(hi / 60) * 60);
  } else yMax = Math.max(10, Math.ceil(hi / 10) * 10);
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (share: number) => PAD.left + share * plotW;
  const y = (v: number) => PAD.top + plotH - ((v - yMin) / (yMax - yMin)) * plotH;
  const yTicks = [yMin, (yMin + yMax) / 2, yMax];
  const xTicks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-labelledby={`${id}-t`}>
        <title id={`${id}-t`}>
          置き配などを選ぶ世帯の割合を 0% から 100% まで変えたときの{meta.label}。{series.map((s) => s.name).join("と")}の比較。
        </title>
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--grid)" />
            <text x={PAD.left - 6} y={y(v) + 4} fontSize={11} textAnchor="end" fill="var(--muted)">
              {meta.tick(v)}
            </text>
          </g>
        ))}
        {xTicks.map((s) => (
          <text key={s} x={x(s)} y={H - 10} fontSize={11} textAnchor="middle" fill="var(--muted)">
            {Math.round(s * 100)}%
          </text>
        ))}
        {[
          { v: currentShare, label: "いまの設定" },
          { v: 0.5, label: "2030 年度の目標" },
        ].map((m, i) => (
          <g key={m.label}>
            <line x1={x(m.v)} x2={x(m.v)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--muted)" strokeDasharray="3 3" opacity={i === 0 ? 1 : 0.5} />
            <text x={x(m.v) + 4} y={PAD.top + 10 + i * 12} fontSize={10} fill="var(--muted)">
              {m.label}
            </text>
          </g>
        ))}
        {series.map((s) => (
          <g key={s.name}>
            <path
              d={s.points.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.share).toFixed(1)},${y(p[metric]).toFixed(1)}`).join(" ")}
              fill="none"
              stroke={s.color}
              strokeWidth={2.5}
              strokeLinejoin="round"
            />
            {s.points.map((p) => (
              <circle key={p.share} cx={x(p.share)} cy={y(p[metric])} r={3} fill={s.color} stroke="var(--card)" strokeWidth={1.5}>
                <title>
                  {s.name} {Math.round(p.share * 100)}%: 再配達率 {META.redeliveryRate.fmt(p.redeliveryRate)} / 仕事{" "}
                  {META.workMin.fmt(p.workMin)} / 事故 {META.troublePer10k.fmt(p.troublePer10k)}
                </title>
              </circle>
            ))}
          </g>
        ))}
      </svg>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {series.map((s) => (
          <span key={s.name} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
            {s.name}
          </span>
        ))}
        <span>横軸 = 置き配・宅配ボックス・コンビニなどを選んでいる世帯の割合</span>
      </div>
    </div>
  );
}
