import { hasCheap, hasDoor, type Platform, type SimState } from "./model";

export interface RenderTheme {
  bg: string;
  fg: string;
  muted: string;
  border: string;
  grid: string;
  door: string;
  cheap: string;
  fall: string;
  contact: string;
}

export const CANVAS_W = 340;
export const CANVAS_H = 330;

const TOP = 38;
const LEFT = 26;
const RIGHT = 8;

function withAlpha(ctx: CanvasRenderingContext2D, a: number, f: () => void) {
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = a;
  f();
  ctx.globalAlpha = prev;
}

/**
 * 路線網を 1 路線 1 段で描く。1 駅は上下 2 つの四角 (上り・下り番線)。
 * 四角の下の棒の長さが利用者の多さ。塗りつぶし = ホームドア、枠だけ = 工事中、
 * 緑の点 = 安い対策、黄の点 = 最近の転落、赤い輪 = 列車との接触、× = 死亡。
 * 通過列車のある駅は四角の上に小さな ▸ を描く。
 */
export function renderSim(ctx: CanvasRenderingContext2D, s: SimState, theme: RenderTheme) {
  const W = CANVAS_W;
  const H = CANVAS_H;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, W, H);

  const t = s.month;
  const lines = s.params.lines;
  const n = s.params.stationsPerLine;
  const rowH = (H - TOP - 10) / lines;
  const pitch = (W - LEFT - RIGHT) / n;
  const box = Math.min(pitch - 4, rowH * 0.24);

  // 見出し
  const fy = 2027 + Math.floor(Math.min(t, s.params.years * 12 - 1) / 12);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = "700 14px sans-serif";
  ctx.fillStyle = theme.fg;
  ctx.fillText(`${fy} 年度`, 8, 18);
  ctx.font = "10px sans-serif";
  ctx.fillStyle = theme.muted;
  const mo = ((t % 12) + 3) % 12 + 1;
  ctx.fillText(t >= s.params.years * 12 ? "10 年後" : `${mo} 月`, 8, 31);
  let doors = 0;
  for (const p of s.platforms) if (hasDoor(p, t)) doors++;
  ctx.textAlign = "right";
  ctx.font = "700 14px sans-serif";
  ctx.fillStyle = theme.fg;
  ctx.fillText(`${doors} / ${s.platforms.length} 番線`, W - 8, 18);
  ctx.font = "10px sans-serif";
  ctx.fillStyle = theme.muted;
  ctx.fillText(`接触 ${s.contacts} 件・死亡 ${s.deaths} 人`, W - 8, 31);

  let maxR = 0;
  for (const p of s.platforms) maxR = Math.max(maxR, p.riders);

  for (let l = 0; l < lines; l++) {
    const y0 = TOP + rowH * l;
    const cy = y0 + rowH * 0.42;
    ctx.textAlign = "left";
    ctx.font = "600 10px sans-serif";
    ctx.fillStyle = theme.muted;
    ctx.fillText(`${"ABCDEFGH"[l]}線`, 2, cy + 3);
    // 線路
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(LEFT, cy);
    ctx.lineTo(W - RIGHT, cy);
    ctx.stroke();
  }

  const drawPlatform = (p: Platform) => {
    const y0 = TOP + rowH * p.line;
    const cy = y0 + rowH * 0.42;
    const cx = LEFT + pitch * (p.station + 0.5);
    const x = cx - box / 2;
    const y = p.side === 0 ? cy - box - 1 : cy + 1;
    const door = hasDoor(p, t);
    const building = !door && p.orderedAt <= t;
    if (door) {
      ctx.fillStyle = theme.door;
      ctx.fillRect(x, y, box, box);
    } else {
      ctx.fillStyle = theme.bg;
      ctx.fillRect(x, y, box, box);
      ctx.strokeStyle = building ? theme.door : theme.border;
      ctx.lineWidth = 1;
      if (building) ctx.setLineDash([2, 2]);
      ctx.strokeRect(x + 0.5, y + 0.5, box - 1, box - 1);
      ctx.setLineDash([]);
      if (hasCheap(p, t)) {
        ctx.fillStyle = theme.cheap;
        ctx.beginPath();
        ctx.arc(cx, y + box / 2, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // 最近の転落 (1.5 か月)
    const sinceFall = t - p.lastFall;
    if (sinceFall < 1.5) {
      withAlpha(ctx, 1 - sinceFall / 1.5, () => {
        ctx.fillStyle = theme.fall;
        ctx.beginPath();
        ctx.arc(cx + box / 2, y + (p.side === 0 ? 0 : box), 2.4, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    // 接触 (12 か月かけて薄れる)
    const sinceContact = t - p.lastContact;
    if (sinceContact < 12) {
      withAlpha(ctx, Math.max(0.25, 1 - sinceContact / 12), () => {
        ctx.strokeStyle = theme.contact;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(cx, y + box / 2, box * 0.85, 0, Math.PI * 2);
        ctx.stroke();
      });
    }
    // 死亡はずっと残す
    if (p.deaths > 0) {
      ctx.strokeStyle = theme.contact;
      ctx.lineWidth = 1.6;
      const r = box * 0.32;
      const my = y + box / 2;
      ctx.beginPath();
      ctx.moveTo(cx - r, my - r);
      ctx.lineTo(cx + r, my + r);
      ctx.moveTo(cx + r, my - r);
      ctx.lineTo(cx - r, my + r);
      ctx.stroke();
    }
  };

  for (const p of s.platforms) drawPlatform(p);

  // 駅ごとの印: 通過列車 (▸) と利用者の多さ (棒)
  for (const p of s.platforms) {
    if (p.side !== 1) continue;
    const y0 = TOP + rowH * p.line;
    const cy = y0 + rowH * 0.42;
    const cx = LEFT + pitch * (p.station + 0.5);
    if (p.pass) {
      ctx.fillStyle = theme.fg;
      const ty = cy - box - 6;
      ctx.beginPath();
      ctx.moveTo(cx - 2.5, ty - 3);
      ctx.lineTo(cx + 2.5, ty);
      ctx.lineTo(cx - 2.5, ty + 3);
      ctx.closePath();
      ctx.fill();
    }
    const stationRiders = p.riders * 2;
    const len = Math.max(1.5, (Math.sqrt(stationRiders) / Math.sqrt(maxR * 2)) * (pitch - 3));
    ctx.fillStyle = theme.muted;
    ctx.fillRect(cx - len / 2, cy + box + 4, len, 2.5);
  }
}
