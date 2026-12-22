import {
  DAYS,
  HORIZON_MIN,
  JAM_KM,
  capacityPerMinAt,
  fmtDateTime,
  queueKm,
  queueNow,
  tollAt,
  tollFactor,
  type AgentKind,
  type SimState,
} from "./model";

export interface RenderTheme {
  bg: string;
  fg: string;
  muted: string;
  border: string;
  grid: string;
  jam: string;
  time: string;
  day: string;
  cheap: string;
  dear: string;
  capacity: string;
}

export const CANVAS_W = 360;
export const CANVAS_H = 284;

const ROAD_L = 10;
const NECK_X = 300;
const ROAD_R = CANVAS_W - 8;
const ROAD_Y = 66;
const ROAD_H = 22;
/** 道に描く長さ (ボトルネックの手前 50 km) */
const ROAD_KM = 50;
const PX_PER_KM = (NECK_X - ROAD_L) / ROAD_KM;
/** 行列の外を走る車の速さ (km/分、80 km/h) */
const FREE_KM_PER_MIN = 80 / 60;

const HIST_TOP = 136;
const HIST_BOTTOM = 252;
const HIST_L = 10;
const HIST_R = CANVAS_W - 8;
/** 1 時間ごとの棒 (1/1 0 時〜1/5 6 時) */
const BINS = Math.ceil(HORIZON_MIN / 60);

function kindColor(kind: AgentKind, th: RenderTheme): string {
  if (kind === "day") return th.day;
  if (kind === "time") return th.time;
  return th.muted;
}

interface Bins {
  total: number[];
  byKind: Record<AgentKind, number[]>;
}

const binsCache = new WeakMap<SimState, Bins>();
function allBins(s: SimState): Bins {
  let b = binsCache.get(s);
  if (!b) {
    b = {
      total: new Array(BINS).fill(0),
      byKind: { kept: new Array(BINS).fill(0), time: new Array(BINS).fill(0), day: new Array(BINS).fill(0) },
    };
    for (const a of s.agents) {
      const i = Math.floor(a.tArrive / 60);
      if (i < 0 || i >= BINS) continue;
      b.total[i] += s.params.carsPerAgent;
      b.byKind[a.kind][i] += s.params.carsPerAgent;
    }
    binsCache.set(s, b);
  }
  return b;
}

/**
 * 1 つの世界を 1 枚のキャンバスに描く。
 * 上: ボトルネックの手前 50 km の上り線と、そこに伸びる行列。
 * 下: 1 時間ごとにボトルネックへ来た台数 (日や時刻をずらした車は色つき)、通せる台数の線、料金の高い / 安い時間帯の帯。
 */
export function renderSim(ctx: CanvasRenderingContext2D, s: SimState, th: RenderTheme) {
  const W = CANVAS_W;
  const H = CANVAS_H;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = th.bg;
  ctx.fillRect(0, 0, W, H);

  const p = s.params;
  const q = queueNow(s);
  const km = queueKm(q);
  const tIdx = Math.min(HORIZON_MIN - 1, Math.max(0, Math.floor(s.t) - 1));
  const wait = s.delay[tIdx];

  // 時計・料金・行列の状態
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = th.fg;
  ctx.font = "600 18px ui-monospace, monospace";
  ctx.fillText(fmtDateTime(Math.min(s.t, HORIZON_MIN - 1)), ROAD_L, 22);
  const toll = tollAt(p, s.policy.id, Math.min(s.t, DAYS * 1440 - 1));
  const f = toll / p.baseToll;
  ctx.font = "12px sans-serif";
  ctx.fillStyle = f < 0.99 ? th.cheap : f > 1.01 ? th.dear : th.muted;
  ctx.textAlign = "right";
  ctx.fillText(`いまの料金 ${Math.round(toll).toLocaleString()} 円`, W - 8, 20);
  ctx.fillStyle = km >= JAM_KM ? th.jam : th.muted;
  ctx.font = "600 12px sans-serif";
  ctx.fillText(q < 1 ? "渋滞なし" : `渋滞 ${km.toFixed(1)} km・いま着くと ${Math.round(wait)} 分待ち`, W - 8, 38);

  // 道
  ctx.fillStyle = th.grid;
  ctx.fillRect(ROAD_L, ROAD_Y, ROAD_R - ROAD_L, ROAD_H);
  ctx.strokeStyle = th.border;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(ROAD_L, ROAD_Y + ROAD_H / 2);
  ctx.lineTo(ROAD_R, ROAD_Y + ROAD_H / 2);
  ctx.stroke();
  ctx.setLineDash([]);
  // 10 km ごとの目盛り
  ctx.fillStyle = th.muted;
  ctx.font = "10px sans-serif";
  ctx.textAlign = "center";
  for (let k = 10; k <= ROAD_KM; k += 10) {
    const x = NECK_X - k * PX_PER_KM;
    ctx.fillRect(x, ROAD_Y + ROAD_H, 1, 4);
    ctx.fillText(k === ROAD_KM ? `${k} km 手前` : `${k}`, Math.max(x, ROAD_L + 22), ROAD_Y + ROAD_H + 14);
  }

  // 行列
  const qLenPx = Math.min(NECK_X - ROAD_L, km * PX_PER_KM);
  if (q >= 1) {
    ctx.fillStyle = th.jam;
    ctx.globalAlpha = 0.75;
    ctx.fillRect(NECK_X - qLenPx, ROAD_Y + 2, qLenPx, ROAD_H - 4);
    ctx.globalAlpha = 1;
    if (km > ROAD_KM) {
      ctx.font = "600 11px sans-serif";
      ctx.textAlign = "left";
      ctx.fillStyle = th.jam;
      ctx.fillText(`◀ ${ROAD_KM} km より先まで`, ROAD_L, ROAD_Y - 6);
    }
  }
  const tailX = NECK_X - qLenPx;

  // 行列の後ろへ向かって走ってくる車 (1 つの点が 20 台ぶん)
  const lookahead = (tailX - ROAD_L) / PX_PER_KM / FREE_KM_PER_MIN;
  // 行列に着く時刻で並んでいるので、いまより後の最初の世帯から探す
  let lo = 0;
  let hi = s.agents.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (s.agents[mid].tArrive < s.t) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < s.agents.length; i++) {
    const a = s.agents[i];
    const dt = a.tArrive - s.t;
    if (dt > lookahead) break;
    const x = tailX - dt * FREE_KM_PER_MIN * PX_PER_KM;
    const lane = a.id % 2;
    ctx.fillStyle = kindColor(a.kind, th);
    ctx.fillRect(x - 1.5, ROAD_Y + 4 + lane * (ROAD_H / 2), 3, ROAD_H / 2 - 6);
  }

  // ボトルネック
  const capNow = capacityPerMinAt(p, Math.min(s.t, HORIZON_MIN - 1)) * 60;
  const reduced = capNow < p.capacityPerHour * 0.99;
  ctx.fillStyle = reduced ? th.jam : th.fg;
  ctx.fillRect(NECK_X - 1, ROAD_Y - 4, 3, ROAD_H + 8);
  ctx.font = "10px sans-serif";
  ctx.textAlign = "center";
  ctx.fillStyle = reduced ? th.jam : th.muted;
  ctx.fillText(reduced ? "事故" : "サグ", NECK_X, ROAD_Y - 7);
  ctx.textAlign = "right";
  ctx.fillStyle = th.muted;
  ctx.fillText("都市へ →", ROAD_R, ROAD_Y + ROAD_H + 14);

  // 1 時間ごとの到着台数
  const b = allBins(s);
  const capBin = p.capacityPerHour;
  const yMax = Math.max(Math.ceil((capBin * 2) / 1000) * 1000, Math.ceil(Math.max(...b.total) / 1000) * 1000);
  const binW = (HIST_R - HIST_L) / BINS;
  const xOf = (tMin: number) => HIST_L + (tMin / HORIZON_MIN) * (HIST_R - HIST_L);
  const yOf = (v: number) => HIST_BOTTOM - (v / yMax) * (HIST_BOTTOM - HIST_TOP);

  // 料金の帯 (安い時間帯 / 高い時間帯)
  for (let i = 0; i < Math.min(BINS, DAYS * 24); i++) {
    const tf = tollFactor(s.policy.id, Math.floor(i / 24), i % 24);
    if (tf === 1) continue;
    ctx.fillStyle = tf < 1 ? th.cheap : th.dear;
    ctx.globalAlpha = 0.14;
    ctx.fillRect(HIST_L + i * binW, HIST_TOP, binW, HIST_BOTTOM - HIST_TOP);
    ctx.globalAlpha = 1;
  }
  // 日の区切り
  ctx.strokeStyle = th.border;
  ctx.fillStyle = th.muted;
  ctx.font = "10px sans-serif";
  ctx.textAlign = "center";
  for (let d = 0; d <= DAYS; d++) {
    const x = Math.round(xOf(d * 1440)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, HIST_TOP);
    ctx.lineTo(x, HIST_BOTTOM);
    ctx.stroke();
    if (d < DAYS) ctx.fillText(`1/${d + 1}`, xOf(d * 1440 + 720), HIST_BOTTOM + 13);
  }
  ctx.textAlign = "left";
  ctx.fillText("1 時間ごとに来た台数", HIST_L, HIST_TOP - 5);

  const tNowBin = s.t / 60;
  for (let i = 0; i < BINS; i++) {
    const x = HIST_L + i * binW + 0.3;
    const w = Math.max(1, binW - 0.6);
    if (b.total[i] > 0) {
      ctx.strokeStyle = th.border;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, yOf(b.total[i]) + 0.5, Math.max(0.5, w - 1), HIST_BOTTOM - yOf(b.total[i]) - 0.5);
    }
    if (i + 1 > tNowBin) continue;
    let acc = 0;
    for (const k of ["kept", "time", "day"] as const) {
      const v = b.byKind[k][i];
      if (v === 0) continue;
      ctx.fillStyle = kindColor(k, th);
      ctx.globalAlpha = k === "kept" ? 0.55 : 1;
      ctx.fillRect(x, yOf(acc + v), w, yOf(acc) - yOf(acc + v));
      ctx.globalAlpha = 1;
      acc += v;
    }
  }

  // 通せる台数
  ctx.strokeStyle = th.capacity;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 3]);
  ctx.beginPath();
  ctx.moveTo(HIST_L, yOf(capBin));
  ctx.lineTo(HIST_R, yOf(capBin));
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineWidth = 1;
  ctx.fillStyle = th.capacity;
  ctx.textAlign = "right";
  ctx.fillText(`通せる台数 ${capBin.toLocaleString()} 台/時`, HIST_R, yOf(capBin) - 4);

  // いまの時刻
  const xNow = xOf(Math.min(s.t, HORIZON_MIN));
  ctx.strokeStyle = th.fg;
  ctx.beginPath();
  ctx.moveTo(xNow + 0.5, HIST_TOP);
  ctx.lineTo(xNow + 0.5, HIST_BOTTOM);
  ctx.stroke();

  ctx.strokeStyle = th.border;
  ctx.beginPath();
  ctx.moveTo(HIST_L, HIST_BOTTOM + 0.5);
  ctx.lineTo(HIST_R, HIST_BOTTOM + 0.5);
  ctx.stroke();
  ctx.fillStyle = th.muted;
  ctx.textAlign = "right";
  ctx.fillText(`${yMax.toLocaleString()}`, HIST_R, HIST_TOP + 10);
  // 料金の凡例
  ctx.textAlign = "left";
  ctx.fillStyle = th.cheap;
  ctx.fillText("■ 安い", HIST_L, H - 6);
  ctx.fillStyle = th.dear;
  ctx.fillText("■ 高い", HIST_L + 44, H - 6);
  ctx.fillStyle = th.muted;
  ctx.fillText("時間帯の料金", HIST_L + 88, H - 6);
}
