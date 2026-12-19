import { COLS, ROUND_NAMES, ROWS, type Household, type Method, type SimState } from "./model";

export interface RenderTheme {
  bg: string;
  fg: string;
  muted: string;
  border: string;
  grid: string;
  driver: string;
  okihai: string;
  box: string;
  pickup: string;
  fail: string;
}

export const CANVAS_W = 340;
export const CANVAS_H = 456;

const MAP_X = 20;
const MAP_Y = 64;
const CELL = 30;

function px(x: number) {
  return MAP_X + x * CELL;
}
function py(y: number) {
  return MAP_Y + y * CELL;
}

function methodColor(m: Method, theme: RenderTheme): string | null {
  if (m === "okihai") return theme.okihai;
  if (m === "box") return theme.box;
  if (m === "pickup") return theme.pickup;
  return null;
}

function withAlpha(ctx: CanvasRenderingContext2D, a: number, f: () => void) {
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = a;
  f();
  ctx.globalAlpha = prev;
}

export function fmtClock(min: number): string {
  const h = Math.floor(min / 60);
  const m = Math.floor(min % 60);
  return `${h}:${String(m).padStart(2, "0")}`;
}

function drawHousehold(ctx: CanvasRenderingContext2D, h: Household, theme: RenderTheme) {
  const size = h.building >= 0 ? 5 : 11;
  const x = px(h.x) - size / 2;
  const y = py(h.y) - size / 2;
  const c = methodColor(h.method, theme);
  if (c) {
    ctx.fillStyle = c;
    ctx.fillRect(x, y, size, size);
  } else {
    ctx.strokeStyle = theme.muted;
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
  }
}

/**
 * 配達エリアを上から見た図。四角が世帯 (色 = 受け取り方)、大きな枠がマンション。
 * 青い丸がドライバー。不在で持ち戻った家には赤い ×、置き配の事故には赤い ! が出る。
 */
export function renderSim(ctx: CanvasRenderingContext2D, s: SimState, theme: RenderTheme) {
  const W = CANVAS_W;
  const H = CANVAS_H;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, W, H);

  // 見出し: 時刻と便、届けた数
  const d = s.driver;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = "700 15px sans-serif";
  ctx.fillStyle = theme.fg;
  ctx.fillText(fmtClock(s.t), 10, 20);
  ctx.font = "11px sans-serif";
  ctx.fillStyle = theme.muted;
  const roundLabel = d.finished ? "配達終了" : d.round < 0 ? "積み込み中" : `${ROUND_NAMES[d.round]}の便`;
  ctx.fillText(roundLabel, 56, 20);
  ctx.textAlign = "right";
  ctx.font = "700 14px sans-serif";
  ctx.fillStyle = theme.fg;
  ctx.fillText(`${s.delivered} / ${s.parcels.length} 個`, W - 10, 20);
  ctx.font = "10px sans-serif";
  ctx.fillStyle = theme.muted;
  ctx.fillText("届けた", W - 10, 33);
  ctx.textAlign = "left";
  ctx.fillStyle = theme.fail;
  ctx.font = "600 11px sans-serif";
  ctx.fillText(`持ち戻り ${s.fails} 回`, 10, 38);
  if (s.lockerFull > 0) {
    ctx.fillStyle = theme.muted;
    ctx.font = "10px sans-serif";
    ctx.fillText(`ボックス満杯 ${s.lockerFull}`, 100, 38);
  }

  // 営業所とコンビニ (上端)
  ctx.fillStyle = theme.muted;
  ctx.font = "10px sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("営業所", px(0) + 9, MAP_Y - 8);
  ctx.textAlign = "center";
  ctx.fillStyle = theme.pickup;
  ctx.fillText("コンビニ・ロッカー", px(COLS / 2), MAP_Y - 8);

  // 道 (マスの境目)
  ctx.strokeStyle = theme.grid;
  ctx.lineWidth = 1;
  for (let c = 0; c <= COLS; c++) {
    ctx.beginPath();
    ctx.moveTo(px(c), py(0));
    ctx.lineTo(px(c), py(ROWS));
    ctx.stroke();
  }
  for (let r = 0; r <= ROWS; r++) {
    ctx.beginPath();
    ctx.moveTo(px(0), py(r));
    ctx.lineTo(px(COLS), py(r));
    ctx.stroke();
  }

  // マンション
  for (const b of s.buildings) {
    const x = px(b.c) + 2;
    const y = py(b.r) + 2;
    const w = CELL * 2 - 4;
    const h = CELL * 2 - 4;
    ctx.fillStyle = theme.bg;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = theme.border;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, w, h);
    ctx.font = "9px sans-serif";
    ctx.textAlign = "left";
    ctx.fillStyle = b.okihaiAllowed ? theme.okihai : theme.muted;
    ctx.fillText(b.okihaiAllowed ? "置き配可" : "置き配不可", x + 3, y + 10);
    // 宅配ボックス (下端の小さな四角。塗り = 使用中)
    const n = b.lockers;
    const gap = Math.min(4.5, (w - 6) / n);
    for (let i = 0; i < n; i++) {
      const lx = x + 3 + i * gap;
      const ly = y + h - 6;
      if (i < b.lockerOwners.length) {
        ctx.fillStyle = theme.box;
        ctx.fillRect(lx, ly, gap - 1, 4);
      } else {
        ctx.strokeStyle = theme.box;
        ctx.lineWidth = 0.8;
        ctx.strokeRect(lx + 0.4, ly + 0.4, gap - 1.8, 3.2);
      }
    }
  }

  for (const h of s.households) drawHousehold(ctx, h, theme);

  // できごと
  for (const ev of s.events) {
    const age = s.t - ev.t;
    if (age < 0) continue;
    const h = s.households[ev.hh];
    const x = px(h.x);
    const y = py(h.y);
    if (ev.kind === "fail") {
      withAlpha(ctx, Math.max(0.15, 1 - age / 40), () => {
        ctx.strokeStyle = theme.fail;
        ctx.lineWidth = 2;
        const r = h.building >= 0 ? 3.5 : 6;
        ctx.beginPath();
        ctx.moveTo(x - r, y - r);
        ctx.lineTo(x + r, y + r);
        ctx.moveTo(x + r, y - r);
        ctx.lineTo(x - r, y + r);
        ctx.stroke();
      });
    } else if (ev.kind === "trouble") {
      ctx.fillStyle = theme.fail;
      ctx.font = "700 13px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("!", x + 7, y - 3);
    } else if (age < 6) {
      withAlpha(ctx, 1 - age / 6, () => {
        ctx.strokeStyle = ev.kind === "ok" ? theme.fg : ev.kind === "okihai" ? theme.okihai : theme.box;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, 6 + age * 1.5, 0, Math.PI * 2);
        ctx.stroke();
      });
    }
  }

  // ドライバー
  ctx.beginPath();
  ctx.arc(px(d.x), py(d.y), 5.5, 0, Math.PI * 2);
  ctx.fillStyle = theme.driver;
  ctx.fill();
  ctx.strokeStyle = theme.bg;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // 下端: 届け方の内訳
  const by = s.deliveredBy;
  ctx.textAlign = "left";
  ctx.font = "10px sans-serif";
  const items: [string, number, string][] = [
    ["対面", by.face, theme.fg],
    ["置き配", by.okihai, theme.okihai],
    ["ボックス", by.box, theme.box],
    ["コンビニ等", by.pickup, theme.pickup],
  ];
  let x = 10;
  for (const [label, n, color] of items) {
    ctx.fillStyle = color;
    const text = `${label} ${n}`;
    ctx.fillText(text, x, H - 8);
    x += ctx.measureText(text).width + 12;
  }
}
