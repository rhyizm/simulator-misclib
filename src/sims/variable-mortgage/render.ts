import {
  BURDEN_HIGH,
  BURDEN_MID,
  COHORTS,
  FIRST_LOAN_YEAR,
  PER_COHORT,
  burdenOf,
  fmtYm,
  policyRateAt,
  shownMonth,
  type SimState,
} from "./model";

export interface RenderTheme {
  bg: string;
  fg: string;
  muted: string;
  border: string;
  grid: string;
  low: string;
  mid: string;
  high: string;
  accent: string;
}

export const CANVAS_W = 360;
export const CANVAS_H = 302;

const TOP = 44;
const LABEL_W = 38;
const CELL_W = (CANVAS_W - LABEL_W - 8) / PER_COHORT;
const CELL_H = 15;

/**
 * 1 つの世界の 240 世帯を描く。行 = 借りた年 (上が古い)、1 マス = 1 世帯。
 * 色 = 返済負担率、黒い斜線 = 未払利息あり、白い枠 = 3 か月以内に返済額が上がった。
 */
export function renderSim(ctx: CanvasRenderingContext2D, s: SimState, th: RenderTheme) {
  const W = CANVAS_W;
  const H = CANVAS_H;
  const m = shownMonth(s);
  ctx.fillStyle = th.bg;
  ctx.fillRect(0, 0, W, H);

  // 見出し: いまの月と金利
  ctx.fillStyle = th.fg;
  ctx.font = "600 14px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillText(fmtYm(m), 8, 20);
  let n = 0;
  let rate = 0;
  for (const h of s.households) {
    if (!h.started) continue;
    n++;
    rate += h.rate;
  }
  ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillStyle = th.muted;
  ctx.textAlign = "right";
  ctx.fillText(`政策金利 ${policyRateAt(s, m).toFixed(2)}%`, W - 8, 16);
  ctx.fillText(`適用金利の平均 ${(n ? rate / n : 0).toFixed(2)}%`, W - 8, 31);
  ctx.textAlign = "left";
  ctx.fillText("借りた年", 8, 36);

  for (let row = 0; row < COHORTS; row++) {
    const y = TOP + row * CELL_H;
    ctx.fillStyle = th.muted;
    ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textBaseline = "middle";
    ctx.fillText(String(FIRST_LOAN_YEAR + row), 6, y + CELL_H / 2);
  }
  ctx.textBaseline = "alphabetic";

  for (const h of s.households) {
    const x = LABEL_W + h.col * CELL_W + 1.5;
    const y = TOP + h.row * CELL_H + 2;
    const w = CELL_W - 3;
    const hh = CELL_H - 4;
    if (!h.started) {
      ctx.strokeStyle = th.border;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 2]);
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, hh - 1);
      ctx.setLineDash([]);
      continue;
    }
    const b = burdenOf(h, m);
    ctx.fillStyle = b > BURDEN_HIGH ? th.high : b > BURDEN_MID ? th.mid : th.low;
    ctx.globalAlpha = b > BURDEN_MID ? 1 : 0.45 + Math.min(1, b / BURDEN_MID) * 0.4;
    ctx.fillRect(x, y, w, hh);
    ctx.globalAlpha = 1;
    if (h.unpaid > 0.01) {
      // 未払利息: 斜線
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, hh);
      ctx.clip();
      ctx.strokeStyle = th.bg;
      ctx.lineWidth = 2;
      for (let k = -hh; k < w; k += 5) {
        ctx.beginPath();
        ctx.moveTo(x + k, y + hh);
        ctx.lineTo(x + k + hh, y);
        ctx.stroke();
      }
      ctx.restore();
    }
    if (m - h.lastJumpM < 3) {
      ctx.strokeStyle = th.fg;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x - 0.5, y - 0.5, w + 1, hh + 1);
    }
    if (h.example) {
      ctx.strokeStyle = th.accent;
      ctx.lineWidth = 2;
      ctx.strokeRect(x - 2, y - 2, w + 4, hh + 4);
    }
  }

  ctx.fillStyle = th.muted;
  ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.textAlign = "right";
  ctx.fillText("1 マス = 1 世帯 (35 年・元利均等・変動)", W - 8, H - 6);
  ctx.textAlign = "left";
}
