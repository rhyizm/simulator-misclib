"use client";

import { useId } from "react";
import type { SweepPoint } from "./model";

export interface SweepSeries {
  name: string;
  color: string;
  points: SweepPoint[];
}

const W = 640;
const H = 260;
const PAD = { top: 16, right: 20, bottom: 36, left: 44 };

/**
 * 合格点を変えたときの、免許を失う人 (横軸) × 試験で止めた事故 (縦軸)。どちらも 1,000 人あたり。
 * 灰色の点線は「事故 1 件を止めるのに 25 人 / 50 人 / 100 人が免許を失う」線。
 */
export function SweepChart({ series, currentMark }: { series: SweepSeries[]; currentMark: number }) {
  const id = useId();
  let mx = 0;
  let my = 0;
  for (const s of series)
    for (const p of s.points) {
      mx = Math.max(mx, p.lost);
      my = Math.max(my, p.prevented);
    }
  const xMax = Math.max(50, Math.ceil(mx / 50) * 50);
  const yMax = Math.max(1, Math.ceil(my));
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (v: number) => PAD.left + (v / xMax) * plotW;
  const y = (v: number) => PAD.top + plotH - (v / yMax) * plotH;
  const xTicks = [0, xMax / 2, xMax];
  const yTicks = [0, yMax / 2, yMax];

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-labelledby={`${id}-t`}>
        <title id={`${id}-t`}>
          合格点を変えたときの、免許を失う人と試験で止めた事故の関係。{series.map((s) => s.name).join("と")}の比較。
        </title>
        {yTicks.map((v) => (
          <g key={`y${v}`}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--grid)" />
            <text x={PAD.left - 6} y={y(v) + 4} fontSize={11} textAnchor="end" fill="var(--muted)">
              {Number.isInteger(v) ? v : v.toFixed(1)}
            </text>
          </g>
        ))}
        {xTicks.map((v) => (
          <text key={`x${v}`} x={x(v)} y={H - 18} fontSize={11} textAnchor="middle" fill="var(--muted)">
            {v}
          </text>
        ))}
        <text x={(PAD.left + W - PAD.right) / 2} y={H - 3} fontSize={11} textAnchor="middle" fill="var(--muted)">
          試験で免許を失う人 (1,000 人あたり) →
        </text>
        <text x={PAD.left + 4} y={PAD.top + 10} fontSize={11} fill="var(--muted)">
          ↑ 止めた人身事故 (2 年、1,000 人あたり)
        </text>
        {/* 事故 1 件あたりの免許の数 */}
        {[25, 50, 100].map((k) => {
          const x2 = Math.min(xMax, yMax * k);
          return (
            <g key={k}>
              <line x1={x(0)} y1={y(0)} x2={x(x2)} y2={y(x2 / k)} stroke="var(--muted)" strokeDasharray="2 4" opacity={0.7} />
              <text x={x(x2) - 4} y={y(x2 / k) + (x2 === xMax ? -4 : 12)} fontSize={10} textAnchor="end" fill="var(--muted)">
                1 件に {k} 人
              </text>
            </g>
          );
        })}
        {series.map((s) => (
          <g key={s.name}>
            <path
              d={s.points.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.lost).toFixed(1)},${y(p.prevented).toFixed(1)}`).join(" ")}
              fill="none"
              stroke={s.color}
              strokeWidth={2.5}
              strokeLinejoin="round"
            />
            {s.points.map((p) => (
              <g key={p.passMark}>
                <circle
                  cx={x(p.lost)}
                  cy={y(p.prevented)}
                  r={p.passMark === currentMark ? 5 : 3}
                  fill={s.color}
                  stroke="var(--card)"
                  strokeWidth={1.5}
                >
                  <title>
                    {s.name} 合格 {p.passMark} 点: 免許を失う {p.lost.toFixed(0)} 人、止めた事故 {p.prevented.toFixed(2)} 件、
                    うち違反歴のない人の平均より安全な人 {Math.round(p.safeLostShare * 100)}%
                  </title>
                </circle>
                <text x={x(p.lost) + 5} y={y(p.prevented) - 5} fontSize={10} fill="var(--muted)">
                  {p.passMark}
                </text>
              </g>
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
        <span>点の横の数字 = 合格点。大きい点がいまの設定</span>
      </div>
    </div>
  );
}
