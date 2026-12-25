import { closedDaysLeft, dateLabel, type Child, type SimState } from "./model";

export interface RenderTheme {
  bg: string;
  fg: string;
  muted: string;
  border: string;
  grid: string;
  /** 症状が出る前・軽いままでうつす子 */
  spread: string;
  /** 発症して休んでいる子 */
  sick: string;
  /** 治った子 */
  recovered: string;
  /** 閉鎖中のクラス */
  closed: string;
}

export const CANVAS_W = 360;
export const CANVAS_H = 470;

const HEADER_H = 52;
const PAD_X = 8;
const GAP = 6;
const ROW_H = 68;
const DOT_COLS = 6;

function withAlpha(ctx: CanvasRenderingContext2D, a: number, f: () => void) {
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = a;
  f();
  ctx.globalAlpha = prev;
}

const KIND_LABEL = { school: "登校日", weekend: "土日", holiday: "休み" } as const;

/**
 * 学校を上から見た図。6 学年 × 3 クラスの箱に、30 人の子どもを点で並べる。
 * 色は状態 (かかっていない / うつす / 休んでいる / 治った)。閉鎖中のクラスは箱に色を敷く。
 */
export function renderSim(ctx: CanvasRenderingContext2D, s: SimState, theme: RenderTheme) {
  const W = CANVAS_W;
  const H = CANVAS_H;
  const p = s.params;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, W, H);

  // 直近に描く日 (step のあとは day が 1 進んでいるので、1 つ前の日を表示する)
  const shownDay = Math.max(0, s.day - 1);
  const started = s.day > 0;
  const kind = started ? s.lastDayKind : "school";
  const noSchool = kind !== "school";

  // 見出し
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = "700 15px sans-serif";
  ctx.fillStyle = theme.fg;
  ctx.fillText(started ? dateLabel(p, shownDay) : "はじまる前", PAD_X, 20);
  ctx.font = "11px sans-serif";
  ctx.fillStyle = noSchool ? theme.closed : theme.muted;
  ctx.fillText(started ? KIND_LABEL[kind] : "", PAD_X, 38);

  let sick = 0;
  for (const ch of s.children) if (ch.phase === "Sym") sick++;
  let closedN = 0;
  for (let c = 0; c < s.nClasses; c++) if (closedDaysLeft(s, c) > 0) closedN++;
  ctx.textAlign = "right";
  ctx.font = "700 15px sans-serif";
  ctx.fillStyle = theme.sick;
  ctx.fillText(`${sick} 人`, W - PAD_X - 92, 20);
  ctx.fillStyle = closedN > 0 ? theme.closed : theme.muted;
  ctx.fillText(`${closedN} クラス`, W - PAD_X, 20);
  ctx.font = "10px sans-serif";
  ctx.fillStyle = theme.muted;
  ctx.fillText("インフルで欠席", W - PAD_X - 92, 34);
  ctx.fillText("閉鎖中", W - PAD_X, 34);
  ctx.fillText(`かかった子 累計 ${s.infectedTotal} 人`, W - PAD_X, 47);

  const cpg = p.classesPerGrade;
  const boxW = (W - PAD_X * 2 - GAP * (cpg - 1)) / cpg;
  const dx = (boxW - 16) / DOT_COLS;
  const dy = 9.4;

  for (let c = 0; c < s.nClasses; c++) {
    const g = Math.floor(c / cpg);
    const k = c % cpg;
    const x0 = PAD_X + k * (boxW + GAP);
    const y0 = HEADER_H + g * ROW_H;
    const left = closedDaysLeft(s, c);

    if (left > 0) {
      withAlpha(ctx, 0.2, () => {
        ctx.fillStyle = theme.closed;
        ctx.fillRect(x0, y0, boxW, ROW_H - GAP);
      });
    }
    ctx.strokeStyle = left > 0 ? theme.closed : theme.border;
    ctx.lineWidth = left > 0 ? 1.5 : 1;
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, boxW - 1, ROW_H - GAP - 1);

    ctx.textAlign = "left";
    ctx.font = "600 10px sans-serif";
    ctx.fillStyle = theme.muted;
    ctx.fillText(`${g + 1}-${k + 1}`, x0 + 5, y0 + 12);
    if (left > 0) {
      ctx.textAlign = "right";
      ctx.fillStyle = theme.closed;
      ctx.fillText(`閉鎖 あと${left}日`, x0 + boxW - 5, y0 + 12);
    }

    const start = c * p.classSize;
    for (let i = 0; i < p.classSize; i++) {
      const ch = s.children[start + i];
      const col = i % DOT_COLS;
      const row = Math.floor(i / DOT_COLS);
      const x = x0 + 8 + dx * (col + 0.5);
      const y = y0 + 21 + row * dy;
      drawChild(ctx, ch, x, y, theme, noSchool || left > 0);
    }
  }
}

function drawChild(ctx: CanvasRenderingContext2D, ch: Child, x: number, y: number, theme: RenderTheme, away: boolean) {
  const r = 3.1;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  switch (ch.phase) {
    case "P":
    case "A":
      ctx.fillStyle = theme.spread;
      ctx.fill();
      return;
    case "Sym":
      ctx.fillStyle = theme.sick;
      ctx.fill();
      return;
    case "R":
      withAlpha(ctx, 0.6, () => {
        ctx.fillStyle = theme.recovered;
        ctx.fill();
      });
      return;
    case "E":
    case "S":
    default:
      withAlpha(ctx, away ? 0.25 : 0.45, () => {
        ctx.fillStyle = theme.muted;
        ctx.fill();
      });
      if (ch.otherAbsent && !away) {
        ctx.strokeStyle = theme.muted;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(x, y, r + 1.4, 0, Math.PI * 2);
        ctx.stroke();
      }
  }
}
