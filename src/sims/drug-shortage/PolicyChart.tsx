"use client";

import { useId } from "react";
import { getPolicy, type PolicyId, type PolicyPoint } from "./model";

const W = 640;
const H = 300;
const PAD = { top: 20, right: 24, bottom: 42, left: 52 };

/**
 * 横軸 = 10 年間の薬剤費 (据え置き = 100)、縦軸 = 品薄だった薬 × 月。
 * 左下ほど「安くて、棚も空かない」。
 */
export function PolicyChart({ points, highlight }: { points: PolicyPoint[]; highlight: Record<PolicyId, string | undefined> }) {
  const id = useId();
  let xlo = Infinity;
  let xhi = -Infinity;
  let yhi = 0;
  for (const p of points) {
    xlo = Math.min(xlo, p.spendIdx);
    xhi = Math.max(xhi, p.spendIdx);
    yhi = Math.max(yhi, p.shortDrugMonths);
  }
  const xMin = Math.floor(xlo / 2) * 2 - 2;
  const xMax = Math.ceil(xhi / 2) * 2 + 2;
  const yMax = Math.max(50, Math.ceil(yhi / 50) * 50);
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const x = (v: number) => PAD.left + ((v - xMin) / (xMax - xMin)) * plotW;
  const y = (v: number) => PAD.top + plotH - (v / yMax) * plotH;
  const xStep = xMax - xMin > 16 ? 4 : 2;
  const xTicks: number[] = [];
  for (let v = Math.ceil(xMin / xStep) * xStep; v <= xMax; v += xStep) xTicks.push(v);
  const yTicks = [0, yMax / 2, yMax];

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-labelledby={`${id}-t`}>
      <title id={`${id}-t`}>方針ごとの、10 年間の薬剤費と品薄だった薬の月数の関係。</title>
      {yTicks.map((v) => (
        <g key={v}>
          <line x1={PAD.left} x2={W - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--grid)" />
          <text x={PAD.left - 6} y={y(v) + 4} fontSize={11} textAnchor="end" fill="var(--muted)">
            {v}
          </text>
        </g>
      ))}
      {xTicks.map((v) => (
        <g key={v}>
          <line x1={x(v)} x2={x(v)} y1={PAD.top} y2={PAD.top + plotH} stroke="var(--grid)" />
          <text x={x(v)} y={PAD.top + plotH + 16} fontSize={11} textAnchor="middle" fill="var(--muted)">
            {v}
          </text>
        </g>
      ))}
      <text x={PAD.left + plotW / 2} y={H - 6} fontSize={11} textAnchor="middle" fill="var(--muted)">
        10 年間の薬剤費 (先発品への切り替えを含む。据え置き = 100) →
      </text>
      <text
        x={14}
        y={PAD.top + plotH / 2}
        fontSize={11}
        textAnchor="middle"
        fill="var(--muted)"
        transform={`rotate(-90 14 ${PAD.top + plotH / 2})`}
      >
        品薄だった薬 × 月 →
      </text>
      {placeLabels(points, x, y, PAD.left, W - PAD.right).map(({ p, cx, cy, lx, ly, anchor }) => {
        const color = highlight[p.policy];
        return (
          <g key={p.policy}>
            <circle cx={cx} cy={cy} r={color ? 6 : 4.5} fill={color ?? "var(--muted)"} stroke="var(--card)" strokeWidth={2} />
            <text x={lx} y={ly} fontSize={11} textAnchor={anchor} fill={color ? "var(--foreground)" : "var(--muted)"}>
              {getPolicy(p.policy).label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

interface Placed {
  p: PolicyPoint;
  cx: number;
  cy: number;
  lx: number;
  ly: number;
  anchor: "start" | "end";
}

/** ラベルが重ならないよう、点の右・左・上下にずらして置く */
function placeLabels(
  points: PolicyPoint[],
  x: (v: number) => number,
  y: (v: number) => number,
  left: number,
  right: number,
): Placed[] {
  const boxes: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const out: Placed[] = [];
  const sorted = [...points].sort((a, b) => b.shortDrugMonths - a.shortDrugMonths);
  // 点そのものも、ラベルと重ならないように箱として先に置く
  for (const p of points) {
    const cx = x(p.spendIdx);
    const cy = y(p.shortDrugMonths);
    boxes.push({ x0: cx - 8, x1: cx + 8, y0: cy - 8, y1: cy + 8 });
  }
  for (const p of sorted) {
    const cx = x(p.spendIdx);
    const cy = y(p.shortDrugMonths);
    const w = getPolicy(p.policy).label.length * 11;
    const cands: { lx: number; ly: number; anchor: "start" | "end" }[] = [];
    for (const dy of [0, 14, -14, 28, -28, 42]) {
      cands.push({ lx: cx + 9, ly: cy + 4 + dy, anchor: "start" });
      cands.push({ lx: cx - 9, ly: cy + 4 + dy, anchor: "end" });
    }
    let chosen = cands[0];
    for (const c of cands) {
      const x0 = c.anchor === "start" ? c.lx : c.lx - w;
      const x1 = x0 + w;
      if (x0 < left || x1 > right) continue;
      const box = { x0, x1, y0: c.ly - 10, y1: c.ly + 3 };
      if (!boxes.some((b) => b.x0 < box.x1 && box.x0 < b.x1 && b.y0 < box.y1 && box.y0 < b.y1)) {
        chosen = c;
        break;
      }
    }
    const x0 = chosen.anchor === "start" ? chosen.lx : chosen.lx - w;
    boxes.push({ x0, x1: x0 + w, y0: chosen.ly - 10, y1: chosen.ly + 3 });
    out.push({ p, cx, cy, ...chosen });
  }
  return out;
}
