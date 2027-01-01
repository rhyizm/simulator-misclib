import { COMPANIES, DEMAND, DRUGS, dateLabel, effectiveCost, type Product, type SimState } from "./model";

export interface RenderTheme {
  bg: string;
  fg: string;
  muted: string;
  border: string;
  grid: string;
  /** ふつうに出荷 */
  ok: string;
  /** 限定出荷 */
  limited: string;
  /** 供給停止 (業務停止・トラブル) */
  halted: string;
  /** 新規参入の準備中 */
  entering: string;
}

export const CANVAS_W = 360;
export const CANVAS_H = 476;

const HEADER_H = 56;
const COLHEAD_H = 16;
const PAD_X = 6;
const LABEL_W = 84;
const CELL_W = 22;
const ROW_H = 30;
const SHELF_X = PAD_X + LABEL_W + CELL_W * COMPANIES.length + 8;

function withAlpha(ctx: CanvasRenderingContext2D, a: number, f: () => void) {
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = a;
  f();
  ctx.globalAlpha = prev;
}

/**
 * 12 種類の薬 (行) × 8 つの会社 (列) の表。マスの色は品目の出荷の状態。
 * 右端は薬局の棚: その月に注文のどれだけが届いたか。
 */
export function renderSim(ctx: CanvasRenderingContext2D, s: SimState, theme: RenderTheme) {
  const W = CANVAS_W;
  const H = CANVAS_H;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, W, H);

  const started = s.month > 0;
  const last = s.series[s.series.length - 1];

  // 見出し
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = "700 15px sans-serif";
  ctx.fillStyle = theme.fg;
  ctx.fillText(started ? dateLabel(s.params, s.month - 1) : "はじまる前", PAD_X, 20);
  ctx.font = "11px sans-serif";
  ctx.fillStyle = theme.muted;
  ctx.fillText(`平均薬価 ${last.priceIdx.toFixed(0)} / 平均原価 ${last.costIdx.toFixed(0)}`, PAD_X, 38);
  ctx.fillText("(2027 年 4 月の薬価 = 100)", PAD_X, 51);

  const short = s.drugs.filter((d) => d.supplied < DEMAND * 0.95).length;
  ctx.textAlign = "right";
  ctx.font = "700 15px sans-serif";
  ctx.fillStyle = short > 0 ? theme.halted : theme.muted;
  ctx.fillText(`${started ? short : 0} / 12`, W - PAD_X - 100, 20);
  ctx.fillStyle = last.limitedPct > 0 ? theme.limited : theme.muted;
  ctx.fillText(`${last.limitedPct.toFixed(0)}%`, W - PAD_X, 20);
  ctx.font = "10px sans-serif";
  ctx.fillStyle = theme.muted;
  ctx.fillText("品薄の薬", W - PAD_X - 100, 34);
  ctx.fillText("限定・停止の品目", W - PAD_X, 34);
  ctx.fillText(`作っている品目 ${last.products}`, W - PAD_X, 48);

  // 列の見出し (会社)
  const gy = HEADER_H + COLHEAD_H;
  ctx.font = "600 10px sans-serif";
  ctx.textAlign = "center";
  COMPANIES.forEach((name, c) => {
    const x = PAD_X + LABEL_W + c * CELL_W + CELL_W / 2;
    const halted = s.companyHalt[c] > 0;
    ctx.fillStyle = halted ? theme.halted : theme.muted;
    ctx.fillText(name, x, gy - 4);
  });
  ctx.fillStyle = theme.muted;
  ctx.fillText("薬局の棚", SHELF_X + (W - PAD_X - SHELF_X) / 2, gy - 4);

  // 業務停止中の会社は列に薄く色を敷く
  COMPANIES.forEach((_, c) => {
    if (s.companyHalt[c] <= 0) return;
    withAlpha(ctx, 0.12, () => {
      ctx.fillStyle = theme.halted;
      ctx.fillRect(PAD_X + LABEL_W + c * CELL_W, gy, CELL_W, ROW_H * DRUGS.length);
    });
  });

  const byCell = new Map<string, Product>();
  for (const p of s.products) byCell.set(`${p.drug}:${p.company}`, p);

  DRUGS.forEach((def, d) => {
    const y0 = gy + d * ROW_H;
    const dr = s.drugs[d];
    // 行の区切り
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD_X, y0 + 0.5);
    ctx.lineTo(W - PAD_X, y0 + 0.5);
    ctx.stroke();

    // 薬の名前と、薬価・原価
    ctx.textAlign = "left";
    ctx.font = "600 11px sans-serif";
    ctx.fillStyle = theme.fg;
    ctx.fillText(def.name, PAD_X, y0 + 13);
    const makers = s.products.filter((p) => p.drug === d && p.state !== "gone" && p.state !== "entering");
    const sh = makers.reduce((a, m) => a + m.share, 0);
    const cost = sh > 0 ? makers.reduce((a, m) => a + effectiveCost(s, m) * m.share, 0) / sh : 0;
    const pIdx = (dr.price / dr.price0) * 100;
    const market = dr.price * (1 - dr.discount);
    ctx.font = "9px sans-serif";
    ctx.fillStyle = cost > market ? theme.halted : theme.muted;
    ctx.fillText(
      sh > 0 ? `薬価 ${pIdx.toFixed(0)}・原価 ${((cost / dr.price0) * 100).toFixed(0)}` : `薬価 ${pIdx.toFixed(0)}・作る会社なし`,
      PAD_X,
      y0 + 25,
    );

    // 会社ごとのマス
    COMPANIES.forEach((_, c) => {
      const p = byCell.get(`${d}:${c}`);
      if (!p) return;
      const x = PAD_X + LABEL_W + c * CELL_W + 3;
      const y = y0 + 6;
      const w = CELL_W - 6;
      const h = ROW_H - 12;
      drawCell(ctx, p, x, y, w, h, theme, effectiveCost(s, p) > market);
    });

    // 薬局の棚
    const frac = Math.max(0, Math.min(1, dr.supplied / DEMAND));
    const bx = SHELF_X;
    const bw = W - PAD_X - SHELF_X - 30;
    const by = y0 + 9;
    const bh = ROW_H - 18;
    ctx.strokeStyle = theme.border;
    ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
    const col = !started || frac >= 0.95 ? theme.ok : frac >= 0.7 ? theme.limited : theme.halted;
    ctx.fillStyle = col;
    ctx.fillRect(bx + 1, by + 1, Math.max(0, (bw - 2) * (started ? frac : 1)), bh - 2);
    ctx.textAlign = "right";
    ctx.font = "10px sans-serif";
    ctx.fillStyle = !started || frac >= 0.95 ? theme.muted : col;
    ctx.fillText(`${Math.round((started ? frac : 1) * 100)}%`, W - PAD_X, y0 + 19);
  });

  // 凡例
  const ly = gy + ROW_H * DRUGS.length + 18;
  const items: [string, string, "fill" | "outline"][] = [
    [theme.ok, "出荷", "fill"],
    [theme.limited, "限定出荷", "fill"],
    [theme.halted, "停止", "fill"],
    [theme.halted, "撤退予告", "outline"],
    [theme.entering, "参入準備", "outline"],
  ];
  let lx = PAD_X;
  ctx.font = "10px sans-serif";
  ctx.textAlign = "left";
  for (const [color, label, kind] of items) {
    if (kind === "fill") {
      ctx.fillStyle = color;
      ctx.fillRect(lx, ly - 8, 10, 10);
    } else {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([2, 2]);
      ctx.strokeRect(lx + 0.75, ly - 7.25, 8.5, 8.5);
      ctx.setLineDash([]);
    }
    ctx.fillStyle = theme.muted;
    ctx.fillText(label, lx + 13, ly + 1);
    lx += 13 + ctx.measureText(label).width + 10;
  }
  ctx.fillStyle = theme.muted;
  ctx.fillText("白い点 = 赤字の品目 / × = 撤退した", PAD_X, ly + 17);
}

function drawCell(
  ctx: CanvasRenderingContext2D,
  p: Product,
  x: number,
  y: number,
  w: number,
  h: number,
  theme: RenderTheme,
  losing: boolean,
) {
  switch (p.state) {
    case "gone": {
      ctx.strokeStyle = theme.muted;
      ctx.lineWidth = 1;
      withAlpha(ctx, 0.5, () => {
        ctx.beginPath();
        ctx.moveTo(x + 4, y + 4);
        ctx.lineTo(x + w - 4, y + h - 4);
        ctx.moveTo(x + w - 4, y + 4);
        ctx.lineTo(x + 4, y + h - 4);
        ctx.stroke();
      });
      return;
    }
    case "entering":
    case "exiting": {
      ctx.strokeStyle = p.state === "entering" ? theme.entering : theme.halted;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([2, 2]);
      ctx.strokeRect(x + 0.75, y + 0.75, w - 1.5, h - 1.5);
      ctx.setLineDash([]);
      ctx.font = "9px sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = p.state === "entering" ? theme.entering : theme.halted;
      ctx.fillText(String(p.countdown), x + w / 2, y + h / 2 + 3);
      return;
    }
    default: {
      const color = p.state === "halted" ? theme.halted : p.state === "limited" ? theme.limited : theme.ok;
      // 取り分が大きいほど濃く
      withAlpha(ctx, 0.45 + 0.55 * Math.min(1, p.share * 2), () => {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, w, h);
      });
      if (losing) {
        ctx.fillStyle = theme.bg;
        ctx.beginPath();
        ctx.arc(x + w / 2, y + h / 2, 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = theme.fg;
        ctx.beginPath();
        ctx.arc(x + w / 2, y + h / 2, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}
