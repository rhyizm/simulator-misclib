import {
  GH,
  GW,
  INDOOR_SAFE_DEPTH,
  agentPos,
  currentDepth,
  cx,
  cy,
  hazardHome,
  rainAt,
  underpassClosed,
  type Agent,
  type SimState,
} from "./model";

export interface RenderTheme {
  bg: string;
  fg: string;
  muted: string;
  border: string;
  grid: string;
  water: string;
  walk: string;
  car: string;
  risky: string;
  apt: string;
  danger: string;
  shelter: string;
}

const PX = 11;
const OX = 5;
const OY = 40;
export const CANVAS_W = OX * 2 + GW * PX;
export const CANVAS_H = OY + GH * PX + 6;

function withAlpha(ctx: CanvasRenderingContext2D, a: number, f: () => void) {
  const prev = ctx.globalAlpha;
  ctx.globalAlpha = a;
  f();
  ctx.globalAlpha = prev;
}

function fmtClock(t: number): string {
  const m = Math.floor(t);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}

/**
 * 町を上から見た図。北が上。水の深さを青の濃さで塗り、家・人・車を重ねる。
 */
export function renderSim(ctx: CanvasRenderingContext2D, s: SimState, theme: RenderTheme) {
  const W = CANVAS_W;
  const H = CANVAS_H;
  const { town } = s;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, W, H);

  // 見出し: 時刻と雨
  const rain = rainAt(s.params.flood.rain, s.t);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = "700 14px sans-serif";
  ctx.fillStyle = theme.fg;
  ctx.fillText(fmtClock(s.t), OX, 16);
  ctx.font = "10px sans-serif";
  ctx.fillStyle = theme.muted;
  ctx.fillText(`雨 ${Math.round(rain)} mm/時`, OX + 44, 15);
  const barW = 90;
  ctx.fillStyle = theme.grid;
  ctx.fillRect(OX + 44, 20, barW, 5);
  ctx.fillStyle = rain > s.params.flood.drainCap ? theme.water : theme.muted;
  ctx.fillRect(OX + 44, 20, Math.min(1, rain / 120) * barW, 5);
  // 下水道の能力の目盛り
  ctx.fillStyle = theme.fg;
  ctx.fillRect(OX + 44 + (s.params.flood.drainCap / 120) * barW - 0.5, 18, 1, 9);
  const risk = s.riskHome + s.riskWalk + s.riskCar;
  ctx.textAlign = "right";
  ctx.font = "700 14px sans-serif";
  ctx.fillStyle = risk >= 0.5 ? theme.danger : theme.fg;
  ctx.fillText(`${risk.toFixed(2)} 人`, W - OX, 16);
  ctx.font = "10px sans-serif";
  ctx.fillStyle = theme.muted;
  ctx.fillText("命を落とすおそれ (期待値)", W - OX, 30);

  const X = (gx: number) => OX + gx * PX;
  const Y = (gy: number) => OY + gy * PX;

  // 地面: 低いところほど濃く
  for (let i = 0; i < GW * GH; i++) {
    const k = town.kind[i];
    const x = X(cx(i));
    const y = Y(cy(i));
    if (k === "school") {
      withAlpha(ctx, 0.35, () => {
        ctx.fillStyle = theme.shelter;
        ctx.fillRect(x, y, PX, PX);
      });
      continue;
    }
    if (k === "rail") {
      ctx.fillStyle = theme.grid;
      ctx.fillRect(x, y, PX, PX);
      ctx.fillStyle = theme.muted;
      ctx.fillRect(x, y + PX / 2 - 2, PX, 1);
      ctx.fillRect(x, y + PX / 2 + 1, PX, 1);
      continue;
    }
    if (k === "road" || k === "crossing" || k === "underpass") {
      withAlpha(ctx, 0.55, () => {
        ctx.fillStyle = theme.border;
        ctx.fillRect(x, y, PX, PX);
      });
      continue;
    }
    const low = Math.max(0, Math.min(1, (2.6 - town.z[i]) / 2.8));
    withAlpha(ctx, 0.05 + low * 0.22, () => {
      ctx.fillStyle = theme.muted;
      ctx.fillRect(x, y, PX, PX);
    });
  }

  // 水
  for (let i = 0; i < GW * GH; i++) {
    const d = currentDepth(s, i);
    if (d < 0.03) continue;
    const a = Math.min(0.9, 0.12 + d * 0.5);
    withAlpha(ctx, a, () => {
      ctx.fillStyle = theme.water;
      ctx.fillRect(X(cx(i)), Y(cy(i)), PX, PX);
    });
  }

  // 目印
  ctx.font = "600 9px sans-serif";
  ctx.textAlign = "center";
  ctx.fillStyle = theme.fg;
  ctx.fillText("避難所", X(8.5), Y(1.85));
  const up = town.underpass[2];
  ctx.strokeStyle = theme.fg;
  ctx.lineWidth = 1;
  ctx.strokeRect(X(cx(up)) - 0.5, Y(cy(up) - 2) - 0.5, PX + 1, PX * 5 + 1);
  if (underpassClosed(s, s.t)) {
    // 通行止めの × 印
    {
      ctx.strokeStyle = theme.danger;
      ctx.lineWidth = 2;
      const x0 = X(cx(up));
      const y0 = Y(cy(up) - 3);
      ctx.beginPath();
      ctx.moveTo(x0 + 1, y0 + 1);
      ctx.lineTo(x0 + PX - 1, y0 + PX - 1);
      ctx.moveTo(x0 + PX - 1, y0 + 1);
      ctx.lineTo(x0 + 1, y0 + PX - 1);
      ctx.stroke();
    }
  }
  ctx.textAlign = "left";
  ctx.font = "600 9px sans-serif";
  ctx.lineJoin = "round";
  const tag = (text: string, x: number, y: number) => {
    ctx.strokeStyle = theme.bg;
    ctx.lineWidth = 3;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = theme.fg;
    ctx.fillText(text, x, y);
  };
  tag("アンダーパス", X(cx(up) + 1) + 3, Y(cy(up) - 1));
  tag("踏切", X(cx(town.crossing) + 1) + 2, Y(cy(town.crossing)) + 8);
  tag("窪地", X(cx(town.hollow) + 2), Y(cy(town.hollow) + 1) + 8);

  // 家: 世帯の数だけ小さな点を並べる (1 マスに最大 6 世帯)
  const perCell = new Map<number, Agent[]>();
  for (const a of s.agents) {
    if (!a.house) continue;
    const l = perCell.get(a.house.cell);
    if (l) l.push(a);
    else perCell.set(a.house.cell, [a]);
  }
  for (const [cell, list] of perCell) {
    const x = X(cx(cell));
    const y = Y(cy(cell));
    const type = list[0].house!.type;
    const apt = type === "aptUp" || type === "aptLow";
    ctx.strokeStyle = apt ? theme.apt : type === "two" ? theme.muted : theme.risky;
    ctx.lineWidth = 1;
    if (apt) ctx.strokeRect(x + 1.5, y + 1.5, PX - 3, PX - 3);
    else ctx.strokeRect(x + 2.5, y + 2.5, PX - 5, PX - 5);
    const d = currentDepth(s, cell);
    for (let k = 0; k < list.length; k++) {
      const a = list[k];
      if (a.state !== "home" && a.state !== "gaveUp") continue;
      const h = a.house!;
      const danger = hazardHome(h.type, d, a.elderly) > 0;
      const wet = d > INDOOR_SAFE_DEPTH[h.type] * 0.6;
      ctx.fillStyle = danger ? theme.danger : h.type === "two" || h.type === "aptUp" ? theme.muted : theme.risky;
      const px = apt ? x + 3 + (k % 3) * 2.5 : x + PX / 2 - 1.5;
      const py = apt ? y + 3 + Math.floor(k / 3) * 3 : y + PX / 2 - 1.5;
      ctx.fillRect(px, py, apt ? 2 : 3, apt ? 2 : 3);
      if (wet && !danger && !apt) {
        ctx.strokeStyle = theme.danger;
        ctx.strokeRect(x + 2.5, y + 2.5, PX - 5, PX - 5);
      }
    }
  }

  // 動いている人と車
  for (const a of s.agents) {
    if (a.state !== "moving" && a.state !== "stuck") continue;
    const [gx, gy] = agentPos(a);
    const x = OX + gx * PX;
    const y = OY + gy * PX;
    const d = currentDepth(s, a.cell);
    const bad = a.state === "stuck" || a.stalled || (a.mode === "walk" && d >= 0.3);
    ctx.fillStyle = bad ? theme.danger : a.mode === "car" ? theme.car : theme.walk;
    if (a.mode === "car") {
      ctx.fillRect(x - 3, y - 2, 6, 4);
      if (!a.house) {
        ctx.strokeStyle = theme.bg;
        ctx.lineWidth = 1;
        ctx.strokeRect(x - 3, y - 2, 6, 4);
      }
    } else {
      ctx.beginPath();
      ctx.arc(x, y, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
