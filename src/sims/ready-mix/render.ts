import {
  CHANNEL_LABEL,
  HIST_MAX,
  HIST_MIN,
  HIST_N,
  N_SLOTS,
  dateLabel,
  mixStrength,
  type SimState,
} from "./model";

export interface RenderTheme {
  bg: string;
  fg: string;
  muted: string;
  border: string;
  grid: string;
  /** ふつうの生コン */
  normal: string;
  /** 不正な配合の生コン */
  fraud: string;
  /** 合格 */
  pass: string;
  /** 不合格 */
  fail: string;
  /** 発覚 */
  found: string;
}

export const CANVAS_W = 360;
export const CANVAS_H = 470;

const PAD_X = 8;
const HEADER_H = 56;
const SITE_COLS = 2;
const SITE_H = 58;
const GAP = 6;
const HIST_TOP = HEADER_H + (N_SLOTS / SITE_COLS) * (SITE_H + GAP) + 18;

function withAlpha(ctx: CanvasRenderingContext2D, a: number, f: () => void) {
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = a;
  f();
  ctx.globalAlpha = prev;
}

function fmtM3(v: number): string {
  return v >= 10000 ? `${(v / 10000).toFixed(2)} 万 m³` : `${Math.round(v).toLocaleString("ja-JP")} m³`;
}

/**
 * 工場から見た図。上に出荷先の 6 つの現場 (打設した量のうち不正な分を橙で、直近の試験の合否を小さな四角で)、
 * 下にこれまで打設したトラック 1 台ずつの 28 日強度の分布 (ふつう / 不正) と、合格の線。
 */
export function renderSim(ctx: CanvasRenderingContext2D, s: SimState, theme: RenderTheme) {
  const W = CANVAS_W;
  const H = CANVAS_H;
  const p = s.params;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, W, H);

  const shownDay = Math.max(0, s.day - 1);
  const started = s.day > 0;

  // 見出し
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = "700 15px sans-serif";
  ctx.fillStyle = theme.fg;
  ctx.fillText(started ? dateLabel(shownDay) : "出荷前", PAD_X, 20);
  ctx.font = "11px sans-serif";
  if (s.detectedDay !== null && s.detectedBy) {
    ctx.fillStyle = theme.found;
    ctx.fillText(`${dateLabel(s.detectedDay)} 発覚: ${CHANNEL_LABEL[s.detectedBy]}`, PAD_X, 38);
  } else {
    ctx.fillStyle = theme.fraud;
    ctx.fillText(started ? "不正は続いている (まだ誰も知らない)" : "", PAD_X, 38);
  }

  ctx.textAlign = "right";
  ctx.font = "700 15px sans-serif";
  ctx.fillStyle = theme.fraud;
  ctx.fillText(fmtM3(s.fraudM3), W - PAD_X, 20);
  ctx.font = "10px sans-serif";
  ctx.fillStyle = theme.muted;
  ctx.fillText(`不正な生コン / ${s.fraudSites} 現場`, W - PAD_X, 33);
  ctx.fillText(`試験 ${s.tests.toLocaleString("ja-JP")} 回・不合格 ${s.fails} 回`, W - PAD_X, 46);

  // 現場
  const boxW = (W - PAD_X * 2 - GAP * (SITE_COLS - 1)) / SITE_COLS;
  for (let k = 0; k < N_SLOTS; k++) {
    const site = s.slots[k];
    const col = k % SITE_COLS;
    const row = Math.floor(k / SITE_COLS);
    const x0 = PAD_X + col * (boxW + GAP);
    const y0 = HEADER_H + row * (SITE_H + GAP);
    const pouringToday = site.lastPour === shownDay && started;
    ctx.strokeStyle = pouringToday ? theme.fg : theme.border;
    ctx.lineWidth = 1;
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, boxW - 1, SITE_H - 1);

    ctx.textAlign = "left";
    ctx.font = "600 10px sans-serif";
    ctx.fillStyle = theme.muted;
    ctx.fillText(`現場 ${site.no}`, x0 + 6, y0 + 13);
    ctx.textAlign = "right";
    ctx.font = "10px sans-serif";
    ctx.fillText(`${Math.round(site.poured)} / ${site.total} m³`, x0 + boxW - 6, y0 + 13);

    // 打設した量のバー
    const bx = x0 + 6;
    const bw = boxW - 12;
    const by = y0 + 20;
    const bh = 10;
    withAlpha(ctx, 0.25, () => {
      ctx.fillStyle = theme.muted;
      ctx.fillRect(bx, by, bw, bh);
    });
    const pw = (site.poured / site.total) * bw;
    ctx.fillStyle = theme.normal;
    ctx.fillRect(bx, by, pw, bh);
    if (site.fraudM3 > 0) {
      const fw = Math.max(1.5, (site.fraudM3 / site.total) * bw);
      ctx.fillStyle = theme.fraud;
      ctx.fillRect(bx, by, fw, bh);
    }

    // 直近の試験 (左が古い)
    const sq = 8;
    for (let i = 0; i < site.recent.length; i++) {
      const ok = site.recent[i];
      ctx.fillStyle = ok ? theme.pass : theme.fail;
      const tx = bx + i * (sq + 3);
      if (tx + sq > x0 + boxW - 6) break;
      withAlpha(ctx, ok ? 0.75 : 1, () => ctx.fillRect(tx, by + bh + 8, sq, sq));
    }
    if (site.recent.length === 0) {
      ctx.textAlign = "left";
      ctx.fillStyle = theme.muted;
      ctx.font = "10px sans-serif";
      ctx.fillText("試験はまだ", bx, by + bh + 16);
    }
  }

  // 強度の分布
  const hx0 = PAD_X + 4;
  const hx1 = W - PAD_X - 4;
  const hy1 = H - 26;
  const hy0 = HIST_TOP + 30;
  ctx.textAlign = "left";
  ctx.font = "600 11px sans-serif";
  ctx.fillStyle = theme.fg;
  ctx.fillText("トラック 1 台ずつの 28 日強度", PAD_X, HIST_TOP);

  let maxC = 1;
  for (let i = 0; i < HIST_N; i++) maxC = Math.max(maxC, s.histNormal[i] + s.histFraud[i]);
  const xOf = (v: number) => hx0 + ((v - HIST_MIN) / (HIST_MAX - HIST_MIN)) * (hx1 - hx0);
  const bwid = (hx1 - hx0) / HIST_N;
  const hh = hy1 - hy0;
  for (let i = 0; i < HIST_N; i++) {
    const n = s.histNormal[i];
    const f = s.histFraud[i];
    const x = hx0 + i * bwid;
    const hn = (n / maxC) * hh;
    const hf = (f / maxC) * hh;
    withAlpha(ctx, 0.8, () => {
      ctx.fillStyle = theme.normal;
      ctx.fillRect(x + 0.5, hy1 - hn, bwid - 1, hn);
    });
    ctx.fillStyle = theme.fraud;
    ctx.fillRect(x + 0.5, hy1 - hn - hf, bwid - 1, hf);
  }
  ctx.strokeStyle = theme.border;
  ctx.beginPath();
  ctx.moveTo(hx0, hy1 + 0.5);
  ctx.lineTo(hx1, hy1 + 0.5);
  ctx.stroke();

  const vline = (v: number, color: string, label: string, dash: number[], row: number) => {
    const x = Math.round(xOf(v)) + 0.5;
    ctx.strokeStyle = color;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(x, hy0 - 2);
    ctx.lineTo(x, hy1);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = color;
    ctx.font = "9.5px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(label, x, hy0 - 15 + row * 11);
  };
  vline(0.85 * p.nominal, theme.fail, `85%: ${(0.85 * p.nominal).toFixed(1)}`, [3, 3], 0);
  vline(p.nominal, theme.fg, `呼び強度 ${p.nominal}`, [], 1);
  vline(mixStrength(p), theme.muted, `配合強度 ${mixStrength(p).toFixed(1)}`, [2, 2], 0);

  ctx.font = "10px sans-serif";
  ctx.fillStyle = theme.muted;
  for (let v = HIST_MIN; v <= HIST_MAX; v += 4) {
    ctx.textAlign = "center";
    ctx.fillText(`${v}`, xOf(v), hy1 + 13);
  }
  ctx.textAlign = "right";
  ctx.fillText("N/mm²", hx1, hy1 + 24);
}
