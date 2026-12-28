/**
 * 大雪の予防的通行止めシミュレーション: 純粋な計算モデル。
 *
 * 山あいの高速道路 1 区間 (片側 2 車線、20 km) を、大雪の 36 時間だけ取り出す。
 * - 雪は 1 時間ごとの降雪量 (cm/h) で降り、除雪が追いつかない分だけ路面に積もる。
 * - 路面の雪が深くなると、車は遅くなり、まれに動けなくなる (スタック)。
 *   チェーンや冬用タイヤが足りない大型車ほど動けなくなりやすい。
 * - 1 台が動けなくなると、その後ろの車は全部止まる (立ち往生)。止まっている間は除雪車も入れず、
 *   雪は積もり続ける。雪が深くなりすぎると、後ろの車も自力では動けず、1 台ずつ掘り出すしかない。
 * - 管理者は入口 (IC) を閉めて通行止めにできる。閉めた後に来た車は一般道へ迂回する。
 *   中の車が出切ったら、除雪車を並べて一気に雪をどける (集中除雪)。
 *
 * 時刻はすべて「1 日目 12:00 からの経過秒」。描画や React に依存しない。
 */

/** シミュレーションの開始時刻 (時計の分。1 日目 12:00) */
export const START_MIN = 12 * 60;
/** 区間の長さ (km) */
export const SECTION_KM = 20;
/** 雪のない路面での速さ (km/h) */
export const FREE_KMH = 80;
/** 1 ステップの長さ (秒) */
export const DT = 60;
/** グラフ用の記録間隔 (秒) */
export const SERIES_EVERY = 600;
/** 行列で 1 台が占める長さ (m、2 車線に並ぶので 1 車線あたり 8 m の半分) */
export const QUEUE_GAP_M = 4;
/** 立ち往生がほどけて動き出すときに、行列の先頭から出ていける台数 (台/時) */
const DISCHARGE_PER_H = 1500;

export interface SimParams {
  /** シミュレーションの長さ (時間) */
  hours: number;
  /** 予報の降雪のピーク (cm/h) */
  snowPeak: number;
  /** 予報のピーク時刻 (開始からの時間) */
  snowCenterH: number;
  /** 降る時間の広がり (標準偏差、時間) */
  snowWidthH: number;
  /** ピーク以外にも降り続ける弱い雪 (cm/h) */
  snowBackground: number;
  /** 実際の雪が予報の何倍になるか (1 なら予報どおり) */
  actualScale: number;
  /** 1 時間ごとの降り方のぶれ (対数正規の σ) */
  snowNoise: number;
  /** ピーク時刻のずれ (標準偏差、時間) */
  centerJitterH: number;
  /** 昼間の交通量 (台/時) */
  peakRate: number;
  /** 大型車の割合 */
  truckShare: number;
  /** 大型車のうち、チェーンや冬用タイヤが足りない割合 */
  unequippedShare: number;
  /** 一般道へ迂回すると余分にかかる時間 (時間、雪が 1 時間 4 cm 降っていると 2 倍) */
  detourH: number;
  /** 車が流れている間に除雪できる量 (cm/h) */
  plowOpen: number;
  /** 通行止めにして中が空になってからの集中除雪 (cm/h) */
  plowClosed: number;
  /** 立ち往生で止まっている間に、掘り出しと一緒に進む除雪 (cm/h) */
  plowBlocked: number;
  /** 動けなくなった大型車 1 台を動かすのにかかる時間 (雪のない路面、時間) */
  headClearH: number;
  /** 後ろの車が自力で動き出せる路面の雪の深さ (cm) */
  restartDepth: number;
  /** 雪が深いときに 1 時間に掘り出せる台数 (路面の雪 0 cm のとき) */
  digRate: number;
  /** 通行止めを解除できる路面の雪の深さ (cm) */
  reopenDepth: number;
  seed: number;
}

export interface Policy {
  name: string;
  /** 立ち往生が起きてから入口を閉めるまでの時間 (時間) */
  reactiveDelayH: number;
  /** 降雪がこの値 (cm/h) 以上なら、立ち往生の前に閉める。null なら予防的には閉めない */
  preventiveTh: number | null;
  /** 予報を何時間先まで見て閉めるか (0 なら、いま降っている量だけで決める) */
  forecastLeadH: number;
}

export type VehicleKind = "car" | "truck" | "truckWeak";

export interface Vehicle {
  id: number;
  kind: VehicleKind;
  /** 入口に着く時刻 (秒) */
  tArrive: number;
  /** これだけの「動けなくなりやすさ」がたまると動けなくなる (指数分布、共通の乱数) */
  resist: number;
  /** たまった動けなくなりやすさ */
  hazard: number;
  /** 区間の中の位置 (km) */
  x: number;
  /** 区間を出た時刻 (秒、まだなら -1) */
  tExit: number;
  /** 立ち往生に加わった時刻 (秒、加わっていなければ -1) */
  tTrapped: number;
  /** 立ち往生から抜け出した時刻 (秒) */
  tReleased: number;
  /** 迂回した (入口が閉まっていた) */
  diverted: boolean;
  /** 迂回で余分にかかった時間 (時間)。迂回先の一般道も雪なので、強く降っているほど長い */
  detourH: number;
  /** 自分が動けなくなって立ち往生の原因になった */
  stuck: boolean;
}

export type BlockPhase = "head" | "dig" | "discharge";

export interface Blockage {
  /** 動けなくなった位置 (km) */
  x: number;
  tStart: number;
  phase: BlockPhase;
  /** 先頭の大型車が動けるようになる時刻 (秒) */
  headClearAt: number;
  /** 動けなくなった車 */
  culprit: number;
  /** 掘り出し / 動き出しの端数のたまり */
  credit: number;
}

export interface SeriesPoint {
  t: number;
  /** 立ち往生で止まっている台数 */
  trapped: number;
  /** 路面の雪 (cm) */
  depth: number;
  /** 実際の降雪 (cm/h) */
  snow: number;
  closed: boolean;
}

export interface SimState {
  params: SimParams;
  policy: Policy;
  t: number;
  /** 1 時間ごとの実際の降雪 (cm/h) */
  snowActual: number[];
  /** 1 時間ごとの予報の降雪 (cm/h) */
  snowForecast: number[];
  vehicles: Vehicle[];
  nextArrival: number;
  /** 区間の中を走っている車 (添字) */
  moving: number[];
  /** 立ち往生で止まっている車 (添字、前から順) */
  queue: number[];
  /** 路面の雪の深さ (cm) */
  depth: number;
  blockage: Blockage | null;
  closed: boolean;
  closedReason: "reactive" | "preventive" | null;
  closedSince: number;
  /** 通行止めだった時間の合計 (秒) */
  closedSec: number;
  /** 通行止めの期間 [始まり, 終わり] (終わりが -1 なら続いている) */
  closures: [number, number][];
  /** 立ち往生の発生回数 */
  blockages: number;
  /** 立ち往生が続いた時間の合計 (秒) */
  blockedSec: number;
  maxDepth: number;
  maxTrapped: number;
  series: SeriesPoint[];
}

export interface SimStats {
  t: number;
  /** 入口に着いた台数 */
  arrived: number;
  /** 区間を通り抜けた台数 */
  passed: number;
  /** 迂回した台数 */
  diverted: number;
  /** 立ち往生に巻き込まれた台数 */
  trappedTotal: number;
  /** いま止まっている台数 */
  trappedNow: number;
  /** 3 時間以上閉じ込められた台数 */
  trapped3h: number;
  /** 12 時間以上閉じ込められた台数 */
  trapped12h: number;
  /** いちばん長く閉じ込められた時間 (時間) */
  maxTrappedH: number;
  /** 閉じ込めの合計 (台・時間) */
  trappedHours: number;
  /** 迂回で余分にかかった時間の合計 (台・時間) */
  detourHours: number;
  /** 雪道で遅くなった分の合計 (台・時間) */
  slowHours: number;
  /** 遅れの合計 (台・時間) */
  totalDelayHours: number;
  /** 通行止めの時間 (時間) */
  closedHours: number;
  /** 立ち往生の発生回数 */
  blockages: number;
  /** いちばん多く止まっていた台数 */
  maxTrapped: number;
  /** 路面の雪の最大 (cm) */
  maxDepth: number;
  depth: number;
}

/** 乱数 (mulberry32): seed が同じなら同じ結果になる */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(rng: () => number): number {
  const u = Math.max(1e-12, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

function poisson(lambda: number, rng: () => number): number {
  if (lambda > 30) return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * normal(rng)));
  const L = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  for (;;) {
    p *= rng();
    if (p <= L) return k;
    k++;
  }
}

/** 時間帯ごとの交通量の倍率 (時計の時 0〜23) */
const HOURLY_SHAPE = [
  0.25, 0.2, 0.18, 0.18, 0.25, 0.4, 0.65, 0.85, 0.95, 1, 1, 1, 1, 1, 1, 1, 1, 0.95, 0.85, 0.7, 0.55, 0.45, 0.38, 0.3,
];

/** 開始からの時間 h の時計の時 (0〜23) */
export function clockHour(h: number): number {
  return Math.floor((START_MIN / 60 + h) % 24);
}

/** 予報の降雪 (cm/h)。開始から h 時間目 */
export function forecastAt(p: SimParams, h: number): number {
  const z = (h + 0.5 - p.snowCenterH) / p.snowWidthH;
  return p.snowBackground + p.snowPeak * Math.exp(-0.5 * z * z);
}

/** 路面の雪 (cm) → 速さ (km/h) */
export function speedKmh(depth: number): number {
  return FREE_KMH * Math.max(0.25, 1 - depth / 24);
}

/**
 * 路面の雪 (cm) → 1 km 走るあいだにたまる「動けなくなりやすさ」。
 * 3 cm を超えたあたりから増え始め、10 cm を超えると急に増える。チェーンや冬用タイヤが足りない大型車がいちばん弱い。
 */
export function stuckHazardPerKm(depth: number, kind: VehicleKind): number {
  const d = Math.max(0, depth - 3) / 8;
  const base = 0.005 * d * d * d;
  if (kind === "truckWeak") return base;
  if (kind === "truck") return base * 0.01;
  return base * 0.003;
}

/**
 * その日の雪と車を全部作る。
 * 左右の世界で seed が同じなら、同じ雪・同じ車・同じ「動けなくなりやすさ」になるので、
 * 通行止めのルールだけが違う 2 つの世界を公平に比べられる。
 */
export function createSim(params: SimParams, policy: Policy): SimState {
  const snowRng = mulberry32(params.seed);
  const center = params.snowCenterH + params.centerJitterH * normal(snowRng);
  const peakNoise = Math.exp(0.25 * normal(snowRng));
  const snowActual: number[] = [];
  const snowForecast: number[] = [];
  for (let h = 0; h < params.hours; h++) {
    snowForecast.push(forecastAt(params, h));
    const z = (h + 0.5 - center) / params.snowWidthH;
    const mean = params.snowBackground + params.snowPeak * peakNoise * Math.exp(-0.5 * z * z);
    const v = mean * params.actualScale * Math.exp(params.snowNoise * normal(snowRng) - 0.5 * params.snowNoise ** 2);
    snowActual.push(Math.round(v * 10) / 10);
  }

  const rng = mulberry32(params.seed ^ 0x9e3779b9);
  const vehicles: Vehicle[] = [];
  const demandNoise = Math.exp(0.08 * normal(rng));
  for (let h = 0; h < params.hours; h++) {
    const rate = params.peakRate * HOURLY_SHAPE[clockHour(h)] * demandNoise;
    const n = poisson(rate, rng);
    const times: number[] = [];
    for (let i = 0; i < n; i++) times.push((h + rng()) * 3600);
    times.sort((a, b) => a - b);
    for (const t of times) {
      const isTruck = rng() < params.truckShare;
      const weak = rng() < params.unequippedShare;
      const resist = -Math.log(Math.max(1e-12, rng()));
      vehicles.push({
        id: vehicles.length + 1,
        kind: isTruck ? (weak ? "truckWeak" : "truck") : "car",
        tArrive: t,
        resist,
        hazard: 0,
        x: 0,
        tExit: -1,
        tTrapped: -1,
        tReleased: -1,
        diverted: false,
        detourH: 0,
        stuck: false,
      });
    }
  }

  return {
    params,
    policy,
    t: 0,
    snowActual,
    snowForecast,
    vehicles,
    nextArrival: 0,
    moving: [],
    queue: [],
    depth: 0,
    blockage: null,
    closed: false,
    closedReason: null,
    closedSince: 0,
    closedSec: 0,
    closures: [],
    blockages: 0,
    blockedSec: 0,
    maxDepth: 0,
    maxTrapped: 0,
    series: [{ t: 0, trapped: 0, depth: 0, snow: snowActual[0] ?? 0, closed: false }],
  };
}

/** いまの 1 時間に実際に降っている量 (cm/h) */
export function snowNow(s: SimState): number {
  const h = Math.min(s.snowActual.length - 1, Math.floor(s.t / 3600));
  return s.snowActual[h] ?? 0;
}

/** いまから lead 時間先までの予報の最大 (cm/h) */
export function forecastMax(s: SimState, leadH: number): number {
  const h0 = Math.floor(s.t / 3600);
  let m = 0;
  for (let h = h0; h <= h0 + leadH && h < s.snowForecast.length; h++) m = Math.max(m, s.snowForecast[h]);
  return m;
}

/** 予防的に閉める条件を満たしているか */
function preventiveTrigger(s: SimState): boolean {
  const th = s.policy.preventiveTh;
  if (th === null) return false;
  if (snowNow(s) >= th) return true;
  return s.policy.forecastLeadH > 0 && forecastMax(s, s.policy.forecastLeadH) >= th;
}

function close(s: SimState, reason: "reactive" | "preventive") {
  if (s.closed) return;
  s.closed = true;
  s.closedReason = reason;
  s.closedSince = s.t;
  s.closures.push([s.t, -1]);
}

function reopen(s: SimState) {
  s.closed = false;
  s.closedReason = null;
  const last = s.closures[s.closures.length - 1];
  if (last) last[1] = s.t;
}

/** 立ち往生がほどけて、前から n 台を走らせる */
function release(s: SimState, n: number) {
  const b = s.blockage;
  if (!b) return;
  for (let k = 0; k < n && s.queue.length > 0; k++) {
    const i = s.queue.shift()!;
    const v = s.vehicles[i];
    v.tReleased = s.t;
    v.x = Math.max(0, b.x - (k * QUEUE_GAP_M) / 1000);
    v.hazard = 0;
    s.moving.push(i);
  }
}

export function step(s: SimState, dt: number = DT) {
  if (isFinished(s)) return;
  const p = s.params;
  const dtH = dt / 3600;
  const t1 = s.t + dt;
  const snow = snowNow(s);

  // 入口の開け閉め
  if (s.blockage && !s.closed && s.t - s.blockage.tStart >= s.policy.reactiveDelayH * 3600) close(s, "reactive");
  const prevent = preventiveTrigger(s);
  if (!s.closed && prevent) close(s, "preventive");
  if (
    s.closed &&
    !prevent &&
    !s.blockage &&
    s.queue.length === 0 &&
    s.depth <= p.reopenDepth &&
    s.t - s.closedSince >= 3600
  ) {
    reopen(s);
  }

  // 入口に着いた車
  while (s.nextArrival < s.vehicles.length && s.vehicles[s.nextArrival].tArrive < t1) {
    const i = s.nextArrival++;
    const v = s.vehicles[i];
    if (s.closed) {
      v.diverted = true;
      v.detourH = p.detourH * (1 + snow / 4);
    } else if (s.blockage) {
      // 入口はまだ開いているが、先は止まっている
      v.tTrapped = v.tArrive;
      s.queue.push(i);
    } else {
      s.moving.push(i);
    }
  }

  // 路面の雪
  let plow: number;
  if (s.blockage) plow = p.plowBlocked;
  else if (s.closed && s.moving.length === 0) plow = p.plowClosed;
  else plow = p.plowOpen;
  s.depth = Math.min(80, Math.max(0, s.depth + (snow - plow) * dtH));
  if (s.depth > s.maxDepth) s.maxDepth = s.depth;

  // 走っている車
  const vKmh = speedKmh(s.depth);
  const dx = vKmh * dtH;
  const stillMoving: number[] = [];
  let newBlock: { i: number; x: number } | null = null;
  for (const i of s.moving) {
    const v = s.vehicles[i];
    // 立ち往生の間に走っているのは、その前にいた車と、掘り出されて動き出した車だけ
    if (!s.blockage && !newBlock) {
      v.hazard += stuckHazardPerKm(s.depth, v.kind) * dx;
      if (v.hazard >= v.resist) {
        v.stuck = true;
        newBlock = { i, x: Math.min(SECTION_KM - 0.01, v.x + dx * 0.5) };
        continue;
      }
    }
    v.x += dx;
    if (v.x >= SECTION_KM) {
      v.tExit = t1;
      continue;
    }
    stillMoving.push(i);
  }
  s.moving = stillMoving;

  if (newBlock) {
    const culprit = s.vehicles[newBlock.i];
    culprit.tTrapped = t1;
    const clearH = p.headClearH * (1 + s.depth / 15);
    s.blockage = {
      x: newBlock.x,
      tStart: t1,
      phase: "head",
      headClearAt: t1 + clearH * 3600,
      culprit: newBlock.i,
      credit: 0,
    };
    s.blockages++;
    // 後ろを走っていた車は、まもなく行列につく。前を走っていた車はそのまま出ていく
    const behind = s.moving.filter((i) => s.vehicles[i].x < newBlock!.x).sort((a, b) => s.vehicles[b].x - s.vehicles[a].x);
    const ahead = s.moving.filter((i) => s.vehicles[i].x >= newBlock!.x);
    s.queue = [newBlock.i];
    for (const i of behind) {
      s.vehicles[i].tTrapped = t1;
      s.queue.push(i);
    }
    s.moving = ahead;
  }

  // 立ち往生をほどく
  const b = s.blockage;
  if (b && !newBlock) {
    s.blockedSec += dt;
    if (b.phase === "head" && t1 >= b.headClearAt) {
      b.phase = s.depth <= p.restartDepth ? "discharge" : "dig";
      b.credit = 0;
    }
    if (b.phase === "dig" && s.depth <= p.restartDepth) b.phase = "discharge";
    if (b.phase === "dig" || b.phase === "discharge") {
      const rate = b.phase === "discharge" ? DISCHARGE_PER_H : p.digRate / (1 + s.depth / 10);
      b.credit += rate * dtH;
      const n = Math.floor(b.credit);
      if (n > 0) {
        b.credit -= n;
        const tSave = s.t;
        s.t = t1;
        release(s, n);
        s.t = tSave;
      }
      if (s.queue.length === 0) s.blockage = null;
    }
  }

  if (s.queue.length > s.maxTrapped) s.maxTrapped = s.queue.length;
  if (s.closed) s.closedSec += dt;
  s.t = t1;
  if (Math.floor(t1 / SERIES_EVERY) !== Math.floor((t1 - dt) / SERIES_EVERY)) {
    s.series.push({
      t: t1,
      trapped: s.queue.length,
      depth: Math.round(s.depth * 10) / 10,
      snow,
      closed: s.closed,
    });
  }
}

export function isFinished(s: SimState): boolean {
  return s.t >= s.params.hours * 3600;
}

export function runToEnd(s: SimState): SimState {
  while (!isFinished(s)) step(s, DT);
  return s;
}

export function getStats(s: SimState): SimStats {
  const freeH = SECTION_KM / FREE_KMH;
  let arrived = 0;
  let passed = 0;
  let diverted = 0;
  let trappedTotal = 0;
  let trapped3h = 0;
  let trapped12h = 0;
  let maxTrapped = 0;
  let trappedSec = 0;
  let slowH = 0;
  let detourHours = 0;
  for (let i = 0; i < s.nextArrival; i++) {
    const v = s.vehicles[i];
    arrived++;
    if (v.diverted) {
      diverted++;
      detourHours += v.detourH;
      continue;
    }
    let trapSec = 0;
    if (v.tTrapped >= 0) {
      trappedTotal++;
      const end = v.tReleased >= 0 ? v.tReleased : s.t;
      trapSec = end - v.tTrapped;
      trappedSec += trapSec;
      if (trapSec >= 3 * 3600) trapped3h++;
      if (trapSec >= 12 * 3600) trapped12h++;
      if (trapSec > maxTrapped) maxTrapped = trapSec;
    }
    if (v.tExit >= 0) {
      passed++;
      slowH += Math.max(0, (v.tExit - v.tArrive - trapSec) / 3600 - freeH);
    }
  }
  const trappedHours = trappedSec / 3600;
  return {
    t: s.t,
    arrived,
    passed,
    diverted,
    trappedTotal,
    trappedNow: s.queue.length,
    trapped3h,
    trapped12h,
    maxTrappedH: maxTrapped / 3600,
    trappedHours,
    detourHours,
    slowHours: slowH,
    totalDelayHours: trappedHours + detourHours + slowH,
    closedHours: s.closedSec / 3600,
    blockages: s.blockages,
    maxTrapped: s.maxTrapped,
    maxDepth: s.maxDepth,
    depth: s.depth,
  };
}

export type AggregateStats = Omit<SimStats, "t" | "trappedNow" | "depth"> & {
  /** 立ち往生が 1 回でも起きた日の割合 */
  blockDayShare: number;
  /** 3 時間以上閉じ込められた車が出た日の割合 */
  severeDayShare: number;
  /** 通行止めをした日の割合 */
  closedDayShare: number;
};

/** 乱数を変えて runs 回まわした平均 */
export function aggregate(params: SimParams, policy: Policy, runs: number): AggregateStats {
  const keys = [
    "arrived",
    "passed",
    "diverted",
    "trappedTotal",
    "trapped3h",
    "trapped12h",
    "maxTrappedH",
    "trappedHours",
    "detourHours",
    "slowHours",
    "totalDelayHours",
    "closedHours",
    "blockages",
    "maxTrapped",
    "maxDepth",
  ] as const;
  const acc = Object.fromEntries(keys.map((k) => [k, 0])) as Record<(typeof keys)[number], number>;
  let blockDays = 0;
  let severeDays = 0;
  let closedDays = 0;
  for (let r = 0; r < runs; r++) {
    const st = getStats(runToEnd(createSim({ ...params, seed: params.seed + r * 7919 }, policy)));
    for (const k of keys) acc[k] += st[k];
    if (st.blockages > 0) blockDays++;
    if (st.trapped3h > 0) severeDays++;
    if (st.closedHours > 0) closedDays++;
  }
  for (const k of keys) acc[k] /= runs;
  return { ...acc, blockDayShare: blockDays / runs, severeDayShare: severeDays / runs, closedDayShare: closedDays / runs };
}

/** 開始からの秒 → "2日目 3:40" */
export function fmtClock(t: number): string {
  const total = START_MIN + Math.floor(t / 60);
  const day = Math.floor(total / 1440) + 1;
  const h = Math.floor((total % 1440) / 60);
  const m = total % 60;
  return `${day}日目 ${h}:${String(m).padStart(2, "0")}`;
}

/** 開始からの秒 → "3:40" (日付なし) */
export function fmtHM(t: number): string {
  const total = START_MIN + Math.floor(t / 60);
  const h = Math.floor((total % 1440) / 60);
  const m = total % 60;
  return `${h}:${String(m).padStart(2, "0")}`;
}
