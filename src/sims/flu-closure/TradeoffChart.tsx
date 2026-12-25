"use client";

import { useId } from "react";
import type { TradeoffPoint, TradeoffSeries } from "./model";

const W = 640;
const H = 280;
const PAD = { top: 16, right: 20, bottom: 40, left: 48 };

const LINE_COLORS = ["var(--series-1)", "var(--series-3)", "var(--series-4)", "var(--series-7)"];

export interface Marker {
  name: string;
  color: string;
  attackRate: number;
  closedDaysPerChild: number;
}

/**
 * 横軸 = 閉鎖で休んだ登校日 (1 人あたり)、縦軸 = かかった子の割合。
 * 閉鎖の日数ごとに 1 本の線で、点はしきい値。左下ほど「休みも感染も少ない」。
 */
export function TradeoffChart({
  none,
  lines,
  markers,
}: {
  none: TradeoffPoint;
  lines: TradeoffSeries[];
  markers: Marker[];
}) {
  const id = useId();
  let xm = 1;
  let ym = none.attackRate;
  for (const l of lines)
    for (const p of l.points) {
      xm = Math.max(xm, p.closedDaysPerChild);
      ym = Math.max(ym, p.attackRate);
    }
  for (const m of markers) {
    xm = Math.max(xm, m.closedDaysPerChild);
    ym = Math.max(ym, m.attackRate);
  }
  const xMax = Math.ceil(xm / 2) * 2;
  const yMax = Math.min(1, Math.ceil((ym * 100) / 10) / 10);
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (v: number) => PAD.left + (v / xMax) * plotW;
  const y = (v: number) => PAD.top + plotH - (v / yMax) * plotH;
  const xTicks = Array.from({ length: 5 }, (_, i) => (xMax * i) / 4);
  const yTicks = [0, yMax / 2, yMax];

  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-labelledby={`${id}-t`}>
        <title id={`${id}-t`}>
          学級閉鎖のしきい値と日数を変えたときの、閉鎖で休んだ日数とかかった子の割合の関係。
        </title>
        {yTicks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--grid)" />
            <text x={PAD.left - 6} y={y(v) + 4} fontSize={11} textAnchor="end" fill="var(--muted)">
              {Math.round(v * 100)}%
            </text>
          </g>
        ))}
        {xTicks.map((v) => (
          <text key={v} x={x(v)} y={H - 22} fontSize={11} textAnchor="middle" fill="var(--muted)">
            {Number.isInteger(v) ? v : v.toFixed(1)}日
          </text>
        ))}
        <text x={PAD.left + plotW / 2} y={H - 4} fontSize={11} textAnchor="middle" fill="var(--muted)">
          閉鎖で休んだ登校日 (1 人あたり)
        </text>
        <text
          x={12}
          y={PAD.top + plotH / 2}
          fontSize={11}
          textAnchor="middle"
          fill="var(--muted)"
          transform={`rotate(-90 12 ${PAD.top + plotH / 2})`}
        >
          かかった子の割合
        </text>

        {/* 閉鎖なし */}
        <line
          x1={PAD.left}
          x2={W - PAD.right}
          y1={y(none.attackRate)}
          y2={y(none.attackRate)}
          stroke="var(--muted)"
          strokeDasharray="2 4"
        />
        <text x={W - PAD.right} y={y(none.attackRate) - 4} fontSize={10} textAnchor="end" fill="var(--muted)">
          閉鎖しない: {(none.attackRate * 100).toFixed(1)}%
        </text>

        {lines.map((l, li) => {
          const color = LINE_COLORS[li % LINE_COLORS.length];
          const pts = [none, ...l.points.slice().sort((a, b) => b.threshold - a.threshold)];
          const d = pts.map((p, i) => `${i === 0 ? "M" : "L"}${x(p.closedDaysPerChild).toFixed(1)},${y(p.attackRate).toFixed(1)}`).join(" ");
          return (
            <g key={l.days}>
              <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
              {l.points.map((p) => (
                <g key={p.threshold}>
                  <circle cx={x(p.closedDaysPerChild)} cy={y(p.attackRate)} r={3.5} fill={color} stroke="var(--card)" strokeWidth={1.5}>
                    <title>
                      欠席 {Math.round(p.threshold * 100)}% で {l.days} 日閉鎖: かかった子 {(p.attackRate * 100).toFixed(1)}% /
                      閉鎖で休んだ日 {p.closedDaysPerChild.toFixed(2)} 日 / 欠席と閉鎖の合計 {p.missedDaysPerChild.toFixed(2)} 日
                    </title>
                  </circle>
                  {li === lines.length - 1 && (
                    <text x={x(p.closedDaysPerChild) + 5} y={y(p.attackRate) - 5} fontSize={9.5} fill="var(--muted)">
                      {Math.round(p.threshold * 100)}%
                    </text>
                  )}
                </g>
              ))}
            </g>
          );
        })}

        {markers.map((m) => (
          <g key={m.name}>
            <rect
              x={x(m.closedDaysPerChild) - 5}
              y={y(m.attackRate) - 5}
              width={10}
              height={10}
              fill="none"
              stroke={m.color}
              strokeWidth={2.5}
            >
              <title>
                {m.name}: かかった子 {(m.attackRate * 100).toFixed(1)}% / 閉鎖で休んだ日 {m.closedDaysPerChild.toFixed(2)} 日
              </title>
            </rect>
          </g>
        ))}
      </svg>
      <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        {lines.map((l, li) => (
          <span key={l.days} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: LINE_COLORS[li % LINE_COLORS.length] }} aria-hidden />
            {l.days} 日閉じる
          </span>
        ))}
        {markers.map((m) => (
          <span key={m.name} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 border-2" style={{ borderColor: m.color }} aria-hidden />
            {m.name}
          </span>
        ))}
        <span>点の数字 = 閉じるしきい値 (欠席の割合)。左下ほど、休みも感染も少ない。</span>
      </div>
    </div>
  );
}
