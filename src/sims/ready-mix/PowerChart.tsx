"use client";

import { useId } from "react";
import type { PowerSeries } from "./model";

const W = 640;
const H = 260;
const PAD = { top: 16, right: 20, bottom: 40, left: 48 };
const LINE_COLORS = ["var(--series-1)", "var(--series-3)"];

/**
 * 横軸 = 不正による 28 日強度の変化 (右ほど大きく下がる)、縦軸 = 強度試験だけで 1 年以内に見つかる割合。
 */
export function PowerChart({ lines, current }: { lines: PowerSeries[]; current: number }) {
  const id = useId();
  const shifts = lines[0]?.points.map((p) => p.shift) ?? [0];
  const minS = Math.min(...shifts);
  const maxS = Math.max(...shifts);
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  // 右に行くほど強度が下がる
  const x = (v: number) => PAD.left + ((maxS - v) / (maxS - minS || 1)) * plotW;
  const y = (v: number) => PAD.top + plotH - v * plotH;
  const yTicks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-labelledby={`${id}-t`}>
        <title id={`${id}-t`}>不正で強度がどれだけ下がると、強度試験だけで 1 年以内に見つかるかの割合。</title>
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--grid)" />
            <text x={PAD.left - 6} y={y(v) + 4} fontSize={11} textAnchor="end" fill="var(--muted)">
              {Math.round(v * 100)}%
            </text>
          </g>
        ))}
        {shifts.map((v) => (
          <text key={v} x={x(v)} y={H - 22} fontSize={11} textAnchor="middle" fill="var(--muted)">
            {v === 0 ? "0" : v.toFixed(0)}
          </text>
        ))}
        <text x={PAD.left + plotW / 2} y={H - 4} fontSize={11} textAnchor="middle" fill="var(--muted)">
          不正な車の 28 日強度の変化 (N/mm²、右ほど弱い)
        </text>
        <text
          x={12}
          y={PAD.top + plotH / 2}
          fontSize={11}
          textAnchor="middle"
          fill="var(--muted)"
          transform={`rotate(-90 12 ${PAD.top + plotH / 2})`}
        >
          1 年以内に見つかる割合
        </text>
        {current <= maxS && current >= minS && (
          <g>
            <line x1={x(current)} x2={x(current)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--series-2)" strokeDasharray="4 3" />
            <text x={x(current) + 4} y={PAD.top + 10} fontSize={10} fill="var(--series-2)">
              いまの設定
            </text>
          </g>
        )}
        {lines.map((l, li) => {
          const color = LINE_COLORS[li % LINE_COLORS.length];
          const d = l.points.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.shift).toFixed(1)},${y(p.detected).toFixed(1)}`).join(" ");
          return (
            <g key={l.lot}>
              <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
              {l.points.map((p) => (
                <circle key={p.shift} cx={x(p.shift)} cy={y(p.detected)} r={3.5} fill={color} stroke="var(--card)" strokeWidth={1.5}>
                  <title>
                    {l.lot} m³ に 1 回の試験、強度 {p.shift} N/mm²: 1 年以内に {Math.round(p.detected * 100)}% が見つかる
                  </title>
                </circle>
              ))}
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {lines.map((l, li) => (
          <span key={l.lot} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: LINE_COLORS[li % LINE_COLORS.length] }} aria-hidden />
            {l.lot} m³ に 1 回試験
          </span>
        ))}
        <span>監査・計量記録・内部通報は入れず、強度試験の不合格だけで見つかる割合。</span>
      </div>
    </div>
  );
}
