import { QUEUE_GAP_M, SECTION_KM, fmtClock, snowNow, type SimState, type VehicleKind } from "./model";

export interface RenderTheme {
  bg: string;
  fg: string;
  muted: string;
  border: string;
  grid: string;
  jam: string;
  open: string;
  weak: string;
  depth: string;
  snow: string;
}

export const CANVAS_W = 360;
export const CANVAS_H = 306;

const ROAD_L = 30;
const ROAD_R = CANVAS_W - 10;
const ROAD_Y = 66;
const ROAD_H = 22;
const PX_PER_KM = (ROAD_R - ROAD_L) / SECTION_KM;

const CH_TOP = 158;
const CH_BOTTOM = 276;
const CH_L = 30;
const CH_R = CANVAS_W - 30;
const SNOW_MAX = 10;
const DEPTH_MAX = 60;

function vehicleColor(kind: VehicleKind, th: RenderTheme): string {
  if (kind === "truckWeak") return th.weak;
  if (kind === "truck") return th.fg;
  return th.muted;
}

/**
 * 1 つの世界を 1 枚のキャンバスに描く。
 * 上: 20 km の区間。路面の雪の深さを青白い色の濃さで、車を点で、立ち往生の行列を赤い帯で描く。
 * 下: 1 時間ごとの降雪 (棒)、予報 (点線)、路面に残った雪 (線)、通行止めの時間帯 (上の帯)。
 */
export function renderSim(ctx: CanvasRenderingContext2D, s: SimState, th: RenderTheme) {
  const W = CANVAS_W;
  const H = CANVAS_H;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = th.bg;
  ctx.fillRect(0, 0, W, H);

  const snow = snowNow(s);
  const trapped = s.queue.length;

  // 時計と状態
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = th.fg;
  ctx.font = "600 17px ui-monospace, monospace";
  ctx.fillText(fmtClock(s.t), 10, 22);
  ctx.textAlign = "right";
  ctx.font = "12px sans-serif";
  ctx.fillStyle = th.muted;
  ctx.fillText(`降雪 ${snow.toFixed(1)} cm/h・路面 ${s.depth.toFixed(0)} cm`, W - 10, 21);

  let status: string;
  let statusColor = th.muted;
  if (s.blockage) {
    const h = (s.t - s.blockage.tStart) / 3600;
    const phase = s.blockage.phase === "head" ? "動けない車を移動中" : s.blockage.phase === "dig" ? "1 台ずつ掘り出し中" : "動き出した";
    status = `立ち往生 ${trapped.toLocaleString()} 台・${h.toFixed(1)} 時間目 (${phase})`;
    statusColor = th.jam;
  } else if (s.closed) {
    status = s.moving.length > 0 ? "通行止め: 中の車が出ていくのを待つ" : "通行止め: 集中除雪中";
    statusColor = th.jam;
  } else {
    status = "通行できる";
    statusColor = th.open;
  }
  ctx.textAlign = "left";
  ctx.font = "600 12px sans-serif";
  ctx.fillStyle = statusColor;
  ctx.fillText(status, 10, 40);

  // 道と路面の雪
  ctx.fillStyle = th.grid;
  ctx.fillRect(ROAD_L, ROAD_Y, ROAD_R - ROAD_L, ROAD_H);
  ctx.fillStyle = th.snow;
  ctx.globalAlpha = Math.min(0.9, s.depth / 25);
  ctx.fillRect(ROAD_L, ROAD_Y, ROAD_R - ROAD_L, ROAD_H);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = th.border;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(ROAD_L, ROAD_Y + ROAD_H / 2);
  ctx.lineTo(ROAD_R, ROAD_Y + ROAD_H / 2);
  ctx.stroke();
  ctx.setLineDash([]);

  const xOf = (km: number) => ROAD_L + km * PX_PER_KM;

  // 立ち往生の行列
  const b = s.blockage;
  if (b && trapped > 0) {
    const lenKm = (trapped * QUEUE_GAP_M) / 1000;
    const x1 = xOf(b.x);
    const x0 = Math.max(ROAD_L - 26, xOf(b.x - lenKm));
    ctx.fillStyle = th.jam;
    ctx.globalAlpha = 0.75;
    ctx.fillRect(x0, ROAD_Y + 2, x1 - x0, ROAD_H - 4);
    ctx.globalAlpha = 1;
    if (b.x - lenKm < -1.5) {
      ctx.font = "600 10px sans-serif";
      ctx.textAlign = "left";
      ctx.fillStyle = th.jam;
      ctx.fillText(`◀ 入口の手前まで ${lenKm.toFixed(1)} km`, ROAD_L - 26, ROAD_Y - 5);
    }
    // 動けなくなった車
    ctx.strokeStyle = th.jam;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x1 - 5, ROAD_Y - 3);
    ctx.lineTo(x1 + 5, ROAD_Y + 7);
    ctx.moveTo(x1 + 5, ROAD_Y - 3);
    ctx.lineTo(x1 - 5, ROAD_Y + 7);
    ctx.stroke();
    ctx.lineWidth = 1;
  }

  // 走っている車
  for (const i of s.moving) {
    const v = s.vehicles[i];
    const x = xOf(v.x);
    const lane = v.id % 2;
    const big = v.kind !== "car";
    ctx.fillStyle = vehicleColor(v.kind, th);
    const w = big ? 4 : 2.5;
    ctx.fillRect(x - w / 2, ROAD_Y + 3 + lane * (ROAD_H / 2), w, ROAD_H / 2 - 6 + (big ? 2 : 0));
  }

  // 入口のゲート
  const gx = ROAD_L - 4;
  ctx.fillStyle = s.closed ? th.jam : th.open;
  ctx.fillRect(gx - 2, ROAD_Y - 8, 4, ROAD_H + 16);
  ctx.font = "10px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(s.closed ? "閉" : "IC", gx, ROAD_Y - 11);

  ctx.fillStyle = th.muted;
  ctx.textAlign = "left";
  ctx.fillText("入口", ROAD_L - 14, ROAD_Y + ROAD_H + 18);
  ctx.textAlign = "center";
  ctx.fillText(`峠 (${SECTION_KM} km)`, (ROAD_L + ROAD_R) / 2, ROAD_Y + ROAD_H + 18);
  ctx.textAlign = "right";
  ctx.fillText("出口", ROAD_R, ROAD_Y + ROAD_H + 18);

  // 数字
  let diverted = 0;
  for (let i = 0; i < s.nextArrival; i++) if (s.vehicles[i].diverted) diverted++;
  ctx.font = "11px sans-serif";
  ctx.textAlign = "left";
  ctx.fillStyle = th.fg;
  ctx.fillText(`一般道へ迂回 ${diverted.toLocaleString()} 台`, 10, ROAD_Y + ROAD_H + 38);
  ctx.textAlign = "right";
  ctx.fillText(`いちばん多く止まった ${s.maxTrapped.toLocaleString()} 台`, W - 10, ROAD_Y + ROAD_H + 38);

  // 下のグラフ
  const hours = s.params.hours;
  const xh = (h: number) => CH_L + (h / hours) * (CH_R - CH_L);
  const ySnow = (v: number) => CH_BOTTOM - (Math.min(v, SNOW_MAX) / SNOW_MAX) * (CH_BOTTOM - CH_TOP);
  const yDepth = (v: number) => CH_BOTTOM - (Math.min(v, DEPTH_MAX) / DEPTH_MAX) * (CH_BOTTOM - CH_TOP);
  const nowH = s.t / 3600;

  ctx.fillStyle = th.muted;
  ctx.font = "10px sans-serif";
  ctx.textAlign = "left";
  ctx.fillText("降雪 cm/h", CH_L - 22, CH_TOP - 14);
  ctx.textAlign = "right";
  ctx.fillStyle = th.depth;
  ctx.fillText("路面の雪 cm", CH_R + 24, CH_TOP - 14);

  // 通行止めの帯
  ctx.fillStyle = th.grid;
  ctx.fillRect(CH_L, CH_TOP - 8, CH_R - CH_L, 5);
  ctx.fillStyle = th.jam;
  for (const [a, e] of s.closures) {
    const end = e < 0 ? s.t : e;
    ctx.fillRect(xh(a / 3600), CH_TOP - 8, Math.max(1, xh(end / 3600) - xh(a / 3600)), 5);
  }

  // 目盛り
  ctx.strokeStyle = th.grid;
  for (const v of [0, 5, 10]) {
    ctx.beginPath();
    ctx.moveTo(CH_L, ySnow(v) + 0.5);
    ctx.lineTo(CH_R, ySnow(v) + 0.5);
    ctx.stroke();
    ctx.fillStyle = th.muted;
    ctx.textAlign = "right";
    ctx.fillText(String(v), CH_L - 4, ySnow(v) + 3);
    ctx.textAlign = "left";
    ctx.fillStyle = th.depth;
    ctx.fillText(String(v * 6), CH_R + 4, ySnow(v) + 3);
  }

  // 実際の降雪 (いままでの分)
  const bw = (CH_R - CH_L) / hours;
  for (let h = 0; h < hours && h <= nowH; h++) {
    const v = s.snowActual[h];
    ctx.fillStyle = th.muted;
    ctx.globalAlpha = 0.55;
    ctx.fillRect(xh(h) + 0.5, ySnow(v), bw - 1, CH_BOTTOM - ySnow(v));
    ctx.globalAlpha = 1;
  }

  // 予報
  ctx.strokeStyle = th.fg;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  for (let h = 0; h < hours; h++) {
    const y = ySnow(s.snowForecast[h]);
    if (h === 0) ctx.moveTo(xh(h), y);
    else ctx.lineTo(xh(h), y);
    ctx.lineTo(xh(h + 1), y);
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // 予防的に閉める降雪
  const th0 = s.policy.preventiveTh;
  if (th0 !== null) {
    ctx.strokeStyle = th.jam;
    ctx.setLineDash([1, 3]);
    ctx.beginPath();
    ctx.moveTo(CH_L, ySnow(th0) + 0.5);
    ctx.lineTo(CH_R, ySnow(th0) + 0.5);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = th.jam;
    ctx.textAlign = "left";
    ctx.fillText(`閉める ${th0} cm/h`, CH_L + 2, ySnow(th0) - 3);
  }

  // 路面の雪
  ctx.strokeStyle = th.depth;
  ctx.lineWidth = 2;
  ctx.beginPath();
  s.series.forEach((p, i) => {
    const x = xh(p.t / 3600);
    const y = yDepth(p.depth);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.lineWidth = 1;

  // 今の時刻
  ctx.strokeStyle = th.fg;
  ctx.beginPath();
  ctx.moveTo(xh(nowH) + 0.5, CH_TOP);
  ctx.lineTo(xh(nowH) + 0.5, CH_BOTTOM);
  ctx.stroke();

  // 軸
  ctx.strokeStyle = th.border;
  ctx.beginPath();
  ctx.moveTo(CH_L, CH_BOTTOM + 0.5);
  ctx.lineTo(CH_R, CH_BOTTOM + 0.5);
  ctx.stroke();
  ctx.fillStyle = th.muted;
  ctx.textAlign = "center";
  for (let h = 0; h <= hours; h += 6) {
    const clock = (12 + h) % 24;
    ctx.fillText(`${clock}時`, xh(h), CH_BOTTOM + 13);
  }
}
