import { START_AGE, START_YEAR, childKind, type SimState } from "./model";

export interface RenderTheme {
  bg: string;
  fg: string;
  muted: string;
  border: string;
  grid: string;
  normal: string;
  anyway: string;
  extra: string;
}

export const CANVAS_W = 380;
export const CANVAS_H = 336;

const COLS = 20;
const LEFT = 10;
const TOP = 52;
const CELL_W = 18;
const CELL_H = 14;

export function yearLabel(t: number): string {
  const y = START_YEAR + Math.floor(t + 1e-9);
  return `${y}年`;
}

export function fmtOku(man: number): string {
  if (man >= 10000) return `${(man / 10000).toFixed(1)} 億円`;
  return `${Math.round(man).toLocaleString("ja-JP")} 万円`;
}

/**
 * 1 つの方針の世界を 1 枚のキャンバスに描く。
 * 1 マス = 1 人の女性。枠は結婚している人、点は子ども。
 * 点の色: 灰 = お金の出ない子、黄 = お金を払ったが、いまの制度でも生まれていた子、緑 = 方針で増えた子。
 */
export function renderSim(ctx: CanvasRenderingContext2D, s: SimState, theme: RenderTheme) {
  const W = CANVAS_W;
  const H = CANVAS_H;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, W, H);

  const age = START_AGE + s.t;
  let births = 0;
  let baseBirths = 0;
  for (let i = 0; i < s.pol.length; i++) {
    births += s.pol[i].children;
    baseBirths += s.base[i].children;
  }

  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = "bold 13px sans-serif";
  ctx.fillStyle = theme.fg;
  ctx.fillText(`${yearLabel(Math.min(s.t, 24.99))}・${Math.floor(Math.min(age, 44.99))} 歳`, 8, 14);
  ctx.font = "11px sans-serif";
  ctx.textAlign = "right";
  ctx.fillStyle = theme.muted;
  ctx.fillText(`払ったお金 ${fmtOku(s.cost)}`, W - 8, 14);

  ctx.textAlign = "left";
  ctx.fillStyle = theme.muted;
  ctx.fillText(`生まれた子 ${births} 人`, 8, 34);
  const extra = births - baseBirths;
  ctx.fillStyle = extra > 0 ? theme.extra : theme.muted;
  ctx.font = "bold 11px sans-serif";
  ctx.fillText(`いまの制度より ${extra >= 0 ? "+" : ""}${extra} 人`, 120, 34);

  for (let i = 0; i < s.women.length; i++) {
    const col = i % COLS;
    const row = Math.floor(i / COLS);
    const x = LEFT + col * CELL_W;
    const y = TOP + row * CELL_H;
    const married = s.women[i].marryAge <= age;
    if (!married) {
      ctx.fillStyle = theme.grid;
      ctx.fillRect(x + 7, y + 5, 3, 3);
      continue;
    }
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 1.5, y + 1.5, CELL_W - 3, CELL_H - 3);
    const n = s.pol[i].children;
    for (let j = 0; j < n; j++) {
      const k = childKind(s, i, j);
      ctx.fillStyle = k === "extra" ? theme.extra : k === "paidAnyway" ? theme.anyway : theme.normal;
      const cx = x + 5 + (j % 3) * 4;
      const cy = y + 5.5 + Math.floor(j / 3) * 4;
      ctx.beginPath();
      ctx.arc(cx, cy, 1.7, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
