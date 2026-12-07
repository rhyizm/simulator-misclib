/**
 * 内水氾濫と避難行動のシミュレーション: 純粋な計算モデル。
 *
 * 600 m × 400 m の低い町を 20 m 四方のマス (30 × 20) に分け、
 * 1. 雨が下水道の能力 (時間 50 mm) を超えた分が地面にあふれ、低いほうへ流れてたまる (水の計算)
 * 2. 住民の世帯が、決められた避難の方針どおりに家にとどまるか、歩くか、車で動く (人の計算)
 * の 2 段に分けて動かす。水の動きは人の行動に左右されないので、同じ雨なら左右の世界で同じ水が流れる。
 *
 * 「命を落とすおそれ」は、水の深さに応じた危険の強さ (ハザード) を時間で積み上げた期待値として数える。
 * 描画や React に依存しないので、ブラウザでも Node のテストでも同じコードが動く。
 */

export const GW = 30;
export const GH = 20;
export const N = GW * GH;
/** 1 マスの一辺 (m) */
export const CELL_M = 20;
/** 人の計算の時間刻み (分) = 10 秒 */
export const DT_MIN = 1 / 6;

export type CellKind = "lot" | "road" | "rail" | "crossing" | "underpass" | "school";

/** 家の種類: 2 階建て / 平屋 / マンションの 2 階以上 / マンションの 1 階 / 半地下の部屋 */
export type HouseType = "two" | "one" | "aptUp" | "aptLow" | "base";

export const HOUSE_LABEL: Record<HouseType, string> = {
  two: "2 階建て",
  one: "平屋",
  aptUp: "マンション 2 階以上",
  aptLow: "マンション 1 階",
  base: "半地下の部屋",
};

/** 家の中にいて危なくなる、地面からの水の深さ (m)。2 階のある家は 2 階の床 (約 3 m) まで */
export const INDOOR_SAFE_DEPTH: Record<HouseType, number> = {
  two: 3.0,
  aptUp: 3.3,
  one: 1.1,
  aptLow: 1.1,
  base: 0.3,
};

/** 2 階へ上がれない家 (平屋・マンション 1 階・半地下) */
export function isRiskyHouse(t: HouseType): boolean {
  return INDOOR_SAFE_DEPTH[t] < 2;
}

export interface House {
  id: number;
  cell: number;
  type: HouseType;
  /** 浸水想定区域にあるか (北の端の高台の家だけ外れる) */
  inZone: boolean;
}

export interface Town {
  kind: CellKind[];
  /** 地面の高さ (m) */
  z: Float32Array;
  houses: House[];
  /** 避難所 (小学校) の入口のマス */
  shelter: number;
  /** アンダーパスのマス (いちばん深いところが中央) */
  underpass: number[];
  /** 線路を渡る踏切のマス */
  crossing: number;
  /** 窪地のいちばん低いマス */
  hollow: number;
}

export const idx = (x: number, y: number) => y * GW + x;
export const cx = (i: number) => i % GW;
export const cy = (i: number) => Math.floor(i / GW);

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

const RAIL_Y = 7;
const ROAD_ROWS = [3, 11, 15, 18];
const UNDERPASS_X = 21;
const CROSSING_X = 4;

function isRoad(x: number, y: number): boolean {
  if (ROAD_ROWS.includes(y)) return true;
  if (x === CROSSING_X || x === UNDERPASS_X) return true;
  if (x === 12 && y !== RAIL_Y) return true;
  if (x === 27 && y > RAIL_Y) return true;
  return false;
}

let townCache: Town | null = null;

/**
 * 町の地図。毎回同じものを返す。
 * 北 (上) が高く、南 (下) が低い。線路は少し盛り上がった土手の上を走り、
 * 西の踏切と東のアンダーパスでしか南北に渡れない。南側の真ん中に大きな窪地、東に小さな窪地がある。
 */
export function getTown(): Town {
  if (townCache) return townCache;
  const kind: CellKind[] = new Array(N).fill("lot");
  const z = new Float32Array(N);
  const rng = mulberry32(20261207);
  const underpass: number[] = [];
  const dips: Record<number, number> = { 5: -0.5, 6: -1.6, 7: -2.9, 8: -1.6, 9: -0.5 };

  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      const i = idx(x, y);
      let h = 2.6 - 0.065 * y;
      // 窪地 (中央) と小さな窪地 (東)
      const r1 = Math.hypot(x - 12, (y - 14.5) * 1.1);
      if (r1 < 6.5) h -= 2.1 * (1 - (r1 / 6.5) ** 2);
      const r2 = Math.hypot(x - 25, y - 16);
      if (r2 < 3.5) h -= 0.6 * (1 - (r2 / 3.5) ** 2);
      h += (rng() - 0.5) * 0.06;
      if (y >= 0 && y <= 2 && x >= 6 && x <= 10) {
        kind[i] = "school";
      } else if (y === RAIL_Y) {
        if (x === CROSSING_X) kind[i] = "crossing";
        else if (x === UNDERPASS_X) kind[i] = "underpass";
        else {
          kind[i] = "rail";
          h += 0.9;
        }
      } else if (isRoad(x, y)) {
        kind[i] = "road";
        h -= 0.08;
      }
      if (x === UNDERPASS_X && dips[y] !== undefined) {
        h += dips[y];
        kind[i] = "underpass";
        underpass.push(i);
      }
      z[i] = h;
    }
  }

  // 家を建てる。マンションは決まった場所に、ほかは空き地の 5 割ほどに戸建て
  const houses: House[] = [];
  const aptCells = [idx(2, 9), idx(9, 10), idx(15, 12), idx(19, 16), idx(24, 10), idx(7, 17), idx(16, 5), idx(25, 1), idx(14, 19)];
  let id = 0;
  for (let i = 0; i < N; i++) {
    if (kind[i] !== "lot") continue;
    const y = cy(i);
    // 町全体が浸水想定区域。北の端 (小学校の並び) だけ外れる
    const inZone = y > 2;
    if (aptCells.includes(i)) {
      for (let k = 0; k < 6; k++) houses.push({ id: id++, cell: i, type: k < 4 ? "aptUp" : "aptLow", inZone });
      continue;
    }
    if (rng() > 0.5) continue;
    const r = rng();
    const type: HouseType = r < 0.74 ? "two" : r < 0.95 ? "one" : "base";
    houses.push({ id: id++, cell: i, type, inZone });
  }

  let hollow = 0;
  for (let i = 0; i < N; i++) if (kind[i] === "lot" && cy(i) > RAIL_Y && z[i] < z[hollow]) hollow = i;
  if (kind[hollow] !== "lot") hollow = idx(12, 14);

  townCache = {
    kind,
    z,
    houses,
    shelter: idx(8, 3),
    underpass,
    crossing: idx(CROSSING_X, RAIL_Y),
    hollow,
  };
  return townCache;
}

// ---------------------------------------------------------------------------
// 雨と水
// ---------------------------------------------------------------------------

/** 雨の強さの折れ線: [分, mm/時] の点を直線でつなぐ */
export type RainCurve = [number, number][];

export function rainAt(curve: RainCurve, t: number): number {
  if (t <= curve[0][0]) return curve[0][1];
  for (let k = 1; k < curve.length; k++) {
    const [t1, r1] = curve[k];
    const [t0, r0] = curve[k - 1];
    if (t <= t1) return r0 + ((r1 - r0) * (t - t0)) / (t1 - t0);
  }
  return curve[curve.length - 1][1];
}

export interface FloodParams {
  rain: RainCurve;
  /** 下水道が流しきれる雨の強さ (mm/時)。これを超えた分が地面にあふれる */
  drainCap: number;
  /** 北の高い町から流れ込む水の量 (この町に降ってあふれた量の何倍か) */
  upstream: number;
  /** 川の水位が堤防を越えて外水氾濫が始まる時刻 (分)。null なら起きない */
  riverBreachAt: number | null;
  /** 外水氾濫で南の端から上がってくる水の高さ (m, 地面の高さと同じ基準) */
  riverPeak: number;
  durationMin: number;
}

export interface Flood {
  /** depth[t * N + i] = 時刻 t 分のマス i の水の深さ (m) */
  depth: Float32Array;
  durationMin: number;
}

const floodCache = new Map<string, Flood>();

function floodKey(p: FloodParams): string {
  return JSON.stringify([p.rain, p.drainCap, p.upstream, p.riverBreachAt, p.riverPeak, p.durationMin]);
}

/**
 * 水の計算。1 分を 6 つ (10 秒) に分け、
 *  - 下水道の能力を超えた雨を各マスに足す (北の端には上の町からの流れ込みも足す)
 *  - となりのマスとの水面の高さの差に比例して水を移す
 *  - 雨が弱まって下水道に余裕ができた分だけ、たまった水を少しずつ抜く
 * を繰り返す。南の端の 2 か所に樋門 (川への排水口) があり、外水氾濫が起きると逆に川の水が入ってくる。
 */
export function computeFlood(p: FloodParams): Flood {
  const key = floodKey(p);
  const hit = floodCache.get(key);
  if (hit) return hit;
  const town = getTown();
  const { z, kind } = town;
  const T = p.durationMin;
  const out = new Float32Array((T + 1) * N);
  const d = new Float64Array(N);
  const flow = new Float64Array(N);
  const SUB = 6;
  const dtSec = 60 / SUB;
  const K = 0.22;
  const sluices = [idx(12, GH - 1), idx(27, GH - 1)];
  const southRoads: number[] = [];
  for (let x = 0; x < GW; x++) if (kind[idx(x, GH - 1)] !== "lot" || x % 3 === 0) southRoads.push(idx(x, GH - 1));
  const northEdge: number[] = [];
  for (let x = 0; x < GW; x++) northEdge.push(idx(x, 0));
  const cellArea = CELL_M * CELL_M;

  for (let t = 0; t <= T; t++) {
    for (let k = 0; k < N; k++) out[t * N + k] = d[k];
    if (t === T) break;
    for (let s = 0; s < SUB; s++) {
      const tm = t + s / SUB;
      const rain = rainAt(p.rain, tm);
      const excess = Math.max(0, rain - p.drainCap) / 1000 / 3600 * dtSec; // m
      const spare = Math.max(0, p.drainCap - rain) / 1000 / 3600 * dtSec * 0.35; // たまった水を抜ける分
      if (excess > 0) {
        for (let k = 0; k < N; k++) if (kind[k] !== "school") d[k] += excess;
        const inflow = (excess * N * p.upstream) / northEdge.length;
        for (const k of northEdge) if (kind[k] !== "school") d[k] += inflow;
      }
      if (spare > 0) for (let k = 0; k < N; k++) d[k] = Math.max(0, d[k] - spare);

      // となりへ流す
      flow.fill(0);
      for (let k = 0; k < N; k++) {
        if (d[k] <= 1e-6) continue;
        const x = k % GW;
        const y = (k - x) / GW;
        const hk = z[k] + d[k];
        let total = 0;
        const nb = [x > 0 ? k - 1 : -1, x < GW - 1 ? k + 1 : -1, y > 0 ? k - GW : -1, y < GH - 1 ? k + GW : -1];
        const q = [0, 0, 0, 0];
        for (let n = 0; n < 4; n++) {
          const j = nb[n];
          if (j < 0 || kind[j] === "school") continue;
          const diff = hk - (z[j] + d[j]);
          if (diff > 0) {
            q[n] = K * Math.min(diff, d[k]);
            total += q[n];
          }
        }
        const scale = total > d[k] * 0.5 ? (d[k] * 0.5) / total : 1;
        for (let n = 0; n < 4; n++) {
          if (q[n] <= 0) continue;
          flow[k] -= q[n] * scale;
          flow[nb[n]] += q[n] * scale;
        }
      }
      for (let k = 0; k < N; k++) d[k] = Math.max(0, d[k] + flow[k]);

      // 南の端: 樋門から川へ (外水氾濫が起きたら川から町へ)
      const breached = p.riverBreachAt !== null && tm >= p.riverBreachAt;
      if (breached) {
        const prog = Math.min(1, (tm - (p.riverBreachAt as number)) / 90);
        const head = p.riverPeak * prog + (1 - prog) * 0.5;
        for (const k of southRoads) {
          const diff = head - (z[k] + d[k]);
          if (diff > 0) d[k] += Math.min(diff, 0.12);
        }
      } else {
        // 樋門 1 か所あたり毎秒 1.5 m³ まで
        for (const k of sluices) {
          const cap = (1.5 * dtSec) / cellArea;
          d[k] = Math.max(0, d[k] - cap);
        }
      }
    }
  }
  const f = { depth: out, durationMin: T };
  if (floodCache.size > 24) floodCache.clear();
  floodCache.set(key, f);
  return f;
}

export function depthAt(f: Flood, cell: number, t: number): number {
  const m = Math.max(0, Math.min(f.durationMin, Math.floor(t)));
  return f.depth[m * N + cell];
}

// ---------------------------------------------------------------------------
// 人
// ---------------------------------------------------------------------------

export type PolicyId = "stay" | "evacLate" | "evacEarly" | "inPlace" | "inPlaceEarly";

export interface Policy {
  id: PolicyId;
  label: string;
  short: string;
  description: string;
}

export const POLICIES: Policy[] = [
  {
    id: "stay",
    label: "何もしない",
    short: "何もしない",
    description: "誰も動かない。2 階のある家の人は水が来たら上へ上がるが、平屋・マンション 1 階・半地下の人もそのまま。",
  },
  {
    id: "evacLate",
    label: "避難指示で全員避難所へ",
    short: "全員避難所へ",
    description: "避難指示が出たら、浸水想定区域の全世帯が北の小学校へ向かう。半分は車で。",
  },
  {
    id: "evacEarly",
    label: "早めに全員避難所へ",
    short: "早めに全員",
    description: "大雨の予測が出た時点で、浸水想定区域の全世帯が北の小学校へ向かう。半分は車で。",
  },
  {
    id: "inPlace",
    label: "とどまる避難 (危ない家だけ近くへ)",
    short: "とどまる",
    description:
      "避難指示が出たら、2 階のある家とマンション 2 階以上の人は家の上の階にとどまる。平屋・マンション 1 階・半地下の人だけ、歩いていちばん近い 2 階のある建物へ移る。",
  },
  {
    id: "inPlaceEarly",
    label: "とどまる + 危ない家は早めに避難所へ",
    short: "とどまる+早め",
    description:
      "2 階のある家とマンション 2 階以上の人は家にとどまる。平屋・マンション 1 階・半地下の人だけ、大雨の予測が出た時点で北の小学校へ向かう (半分は車で)。",
  },
];

export function getPolicy(id: PolicyId): Policy {
  return POLICIES.find((p) => p.id === id) ?? POLICIES[0];
}

export interface SimParams {
  flood: FloodParams;
  /** 大雨の予測 (「早め」の方針が動き出す時刻, 分) */
  forecastAt: number;
  /** 避難指示・記録的短時間大雨情報 (分) */
  warnAt: number;
  /** 避難所へ向かう世帯のうち車を使う割合 */
  carShare: number;
  /** 高齢者だけの世帯の割合 (平屋は 2 倍) */
  elderlyShare: number;
  /** 夜 (暗くて水の中の段差・側溝・ふたの外れたマンホールが見えない) */
  night: boolean;
  /** 町を南北に通り抜ける車 (台/時) */
  throughPerHour: number;
  /** 通り抜ける車が来なくなる時刻 (分)。警察の通行規制など */
  throughUntil: number;
  /** 冠水を感知したらアンダーパスを自動で通行止めにする */
  closeUnderpass: boolean;
  /** 車の運転手が、冠水した道に入る手前で気づいて引き返す確率 */
  noticeProb: number;
  seed: number;
}

export type AgentState = "home" | "moving" | "arrived" | "stuck" | "gaveUp" | "gone";
export type Mode = "walk" | "car";
type Dest = "shelter" | "refuge" | "north" | "south";

export interface Agent {
  id: number;
  /** 住民の世帯なら家, 通り抜ける車なら null */
  house: House | null;
  persons: number;
  elderly: boolean;
  mode: Mode;
  dest: Dest;
  state: AgentState;
  departAt: number;
  cell: number;
  /** 次のマスへの進み具合 (0..1) */
  frac: number;
  next: number;
  /** 引き返す判断をした (水を避けて道を選び直す) */
  aware: boolean;
  /** 車が水につかって止まった */
  stalled: boolean;
  /** 1 人あたりの生き残る確率 */
  survival: number;
  /** 歩いているあいだに浸かった最大の深さ */
  maxWadeDepth: number;
  /** 浸水した 1 階 (半地下) に残った */
  trappedHome: boolean;
  arrivedAt: number;
  lastPlan: number;
}

export interface SeriesPoint {
  t: number;
  rain: number;
  /** 外で水 (10 cm 以上) の中にいる人 */
  outside: number;
  /** 命を落とすおそれ (期待値, 累計) */
  risk: number;
  /** 窪地のいちばん低い家のまわりの深さ (cm) */
  hollowCm: number;
  /** アンダーパスのいちばん深いところ (cm) */
  underpassCm: number;
}

export interface SimState {
  policy: PolicyId;
  params: SimParams;
  town: Town;
  flood: Flood;
  t: number;
  agents: Agent[];
  riskHome: number;
  riskWalk: number;
  riskCar: number;
  series: SeriesPoint[];
  rng: () => number;
  throughAcc: number;
  fields: Map<string, Float64Array>;
}

const WALK_LIMIT = { adult: 0.55, elder: 0.35 };
const CAR_STALL = 0.3;

function isMover(policy: PolicyId, h: House): boolean {
  if (!h.inZone) return false;
  if (policy === "evacLate" || policy === "evacEarly") return true;
  if (policy === "inPlace" || policy === "inPlaceEarly") return isRiskyHouse(h.type);
  return false;
}

function expo(rng: () => number, mean: number): number {
  return -Math.log(1 - rng()) * mean;
}

export function createSim(params: SimParams, policy: PolicyId): SimState {
  const town = getTown();
  const flood = computeFlood(params.flood);
  const rng = mulberry32(params.seed);
  const agents: Agent[] = [];
  const early = policy === "evacEarly" || policy === "inPlaceEarly";
  const trigger = early ? params.forecastAt : params.warnAt;
  for (const h of town.houses) {
    // 乱数の消費は方針によらず同じ順にして、左右の世界で同じ世帯になるようにする
    const elderly = rng() < params.elderlyShare * (h.type === "one" ? 2 : 1);
    const persons = elderly ? 1 + Math.floor(rng() * 2) : 1 + Math.floor(rng() * 4);
    const car = rng() < params.carShare;
    const delayEvac = 2 + Math.min(50, expo(rng, 12));
    const delayMove = 1 + Math.min(30, expo(rng, 6));
    const moves = isMover(policy, h);
    const toShelter = policy === "evacLate" || policy === "evacEarly" || policy === "inPlaceEarly";
    agents.push({
      id: agents.length,
      house: h,
      persons,
      elderly,
      mode: toShelter && car ? "car" : "walk",
      dest: toShelter ? "shelter" : "refuge",
      state: "home",
      departAt: moves ? trigger + (toShelter ? delayEvac : delayMove) : Infinity,
      cell: h.cell,
      frac: 0,
      next: -1,
      aware: false,
      stalled: false,
      survival: 1,
      maxWadeDepth: 0,
      trappedHome: false,
      arrivedAt: NaN,
      lastPlan: -Infinity,
    });
  }
  const s: SimState = {
    policy,
    params,
    town,
    flood,
    t: 0,
    agents,
    riskHome: 0,
    riskWalk: 0,
    riskCar: 0,
    series: [],
    rng: mulberry32(params.seed ^ 0x5bd1e995),
    throughAcc: 0,
    fields: new Map(),
  };
  record(s);
  return s;
}

// ---- 道選び: 行き先からの距離の場 (3 分ごとに、その時点の水の深さで作り直す) ----

class Heap {
  private k: number[] = [];
  private v: number[] = [];
  get size() {
    return this.k.length;
  }
  push(key: number, val: number) {
    const k = this.k;
    const v = this.v;
    k.push(key);
    v.push(val);
    let i = k.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      [k[p], k[i]] = [k[i], k[p]];
      [v[p], v[i]] = [v[i], v[p]];
      i = p;
    }
  }
  pop(): [number, number] {
    const k = this.k;
    const v = this.v;
    const top: [number, number] = [k[0], v[0]];
    const lk = k.pop() as number;
    const lv = v.pop() as number;
    if (k.length > 0) {
      k[0] = lk;
      v[0] = lv;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < k.length && k[l] < k[m]) m = l;
        if (r < k.length && k[r] < k[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]];
        [v[m], v[i]] = [v[i], v[m]];
        i = m;
      }
    }
    return top;
  }
}

type FieldClass = "walkA" | "walkE" | "car" | "carAware";

function passable(s: SimState, cls: FieldClass, i: number, tEpoch: number): boolean {
  const k = s.town.kind[i];
  if (k === "rail" || k === "school") return false;
  const isCarCls = cls === "car" || cls === "carAware";
  if (isCarCls && k === "lot") return false;
  if (k === "underpass" && underpassClosed(s, tEpoch)) return false;
  const d = depthAt(s.flood, i, tEpoch);
  if (cls === "walkA") return d <= WALK_LIMIT.adult;
  if (cls === "walkE") return d <= WALK_LIMIT.elder;
  if (cls === "carAware") return d <= 0.2;
  return true;
}

export function underpassClosed(s: SimState, t: number): boolean {
  if (!s.params.closeUnderpass) return false;
  const mid = s.town.underpass[2];
  // 冠水センサーが 10 cm を感知した時刻以降は通行止め (いちど閉めたら開けない)
  for (let m = 0; m <= Math.floor(t); m++) if (s.flood.depth[m * N + mid] >= 0.1) return true;
  return false;
}

function destCells(s: SimState, dest: Dest): number[] {
  const { town } = s;
  if (dest === "shelter") return [town.shelter];
  if (dest === "north") return [idx(UNDERPASS_X, 0), idx(CROSSING_X, 0), idx(12, 0)];
  if (dest === "south") return [idx(UNDERPASS_X, GH - 1), idx(CROSSING_X, GH - 1), idx(12, GH - 1), idx(27, GH - 1)];
  // 近くの 2 階のある建物 (2 階建て・マンション)
  const set = new Set<number>();
  for (const h of town.houses) if (h.type === "two" || h.type === "aptUp") set.add(h.cell);
  return [...set];
}

function getField(s: SimState, dest: Dest, cls: FieldClass): Float64Array {
  const epoch = Math.floor(s.t / 3) * 3;
  const key = `${epoch}|${dest}|${cls}`;
  const hit = s.fields.get(key);
  if (hit) return hit;
  if (s.fields.size > 64) s.fields.clear();
  const dist = new Float64Array(N).fill(Infinity);
  const heap = new Heap();
  for (const c of destCells(s, dest)) {
    dist[c] = 0;
    heap.push(0, c);
  }
  while (heap.size > 0) {
    const [dk, k] = heap.pop();
    if (dk > dist[k]) continue;
    const x = k % GW;
    const y = (k - x) / GW;
    const nb = [x > 0 ? k - 1 : -1, x < GW - 1 ? k + 1 : -1, y > 0 ? k - GW : -1, y < GH - 1 ? k + GW : -1];
    for (const j of nb) {
      if (j < 0) continue;
      if (!passable(s, cls, j, epoch)) continue;
      // 歩く人は家の敷地 (路地) も通れるが、道を好む
      const cost = s.town.kind[j] === "lot" ? 1.6 : 1;
      const nd = dk + cost;
      if (nd < dist[j]) {
        dist[j] = nd;
        heap.push(nd, j);
      }
    }
  }
  s.fields.set(key, dist);
  return dist;
}

function fieldClass(a: Agent): FieldClass {
  if (a.mode === "car") return a.aware ? "carAware" : "car";
  return a.elderly ? "walkE" : "walkA";
}

/** 距離の場を下っていく次のマス。行き先に着いていれば -2、道がなければ -1 */
function nextCell(s: SimState, a: Agent): number {
  const f = getField(s, a.dest, fieldClass(a));
  if (f[a.cell] === 0) return -2;
  const x = a.cell % GW;
  const y = (a.cell - x) / GW;
  const nb = [x > 0 ? a.cell - 1 : -1, x < GW - 1 ? a.cell + 1 : -1, y > 0 ? a.cell - GW : -1, y < GH - 1 ? a.cell + GW : -1];
  let best = -1;
  let bd = f[a.cell];
  for (const j of nb) {
    if (j < 0) continue;
    if (f[j] < bd) {
      bd = f[j];
      best = j;
    }
  }
  if (best < 0 && Number.isFinite(f[a.cell])) return -1;
  return best;
}

/** 車が乗る最初の道のマス (家にいちばん近い道) */
function nearestRoad(s: SimState, cell: number): number {
  let best = cell;
  let bd = Infinity;
  const x0 = cx(cell);
  const y0 = cy(cell);
  for (let i = 0; i < N; i++) {
    const k = s.town.kind[i];
    if (k !== "road") continue;
    const dd = Math.abs(cx(i) - x0) + Math.abs(cy(i) - y0);
    if (dd < bd) {
      bd = dd;
      best = i;
    }
  }
  return best;
}

// ---- 危険の強さ (1 分あたり、1 人が命を落とす率) ----

/** 家の中: 平屋・マンション 1 階は 1.1 m、半地下は 30 cm を超えると危ない */
export function hazardHome(type: HouseType, d: number, elderly: boolean): number {
  const safe = INDOOR_SAFE_DEPTH[type];
  if (d <= safe) return 0;
  const e = d - safe;
  if (type === "two" || type === "aptUp") return 0.002 * Math.min(8, (e / 0.4) ** 2 + 0.5) * (elderly ? 2 : 1);
  if (type === "base") return 0.006 * Math.min(25, 1 + (e / 0.3) ** 2) * (elderly ? 3 : 1);
  return 0.0015 * Math.min(6, (e / 0.5) ** 2) * (elderly ? 3 : 1);
}

/** 歩いているとき: 見えない側溝・ふたの外れたマンホール・流れに足を取られる */
export function hazardWalk(d: number, elderly: boolean, night: boolean): number {
  if (d < 0.1) return 0;
  return 0.0025 * Math.min(60, (d / 0.5) ** 3) * (elderly ? 3 : 1) * (night ? 2 : 1);
}

/** 車の中: 30 cm で止まり、1 m を超えるとドアが開かず閉じ込められる */
export function hazardCar(d: number): number {
  if (d < CAR_STALL) return 0;
  if (d < 0.9) return 0.002 * (d / 0.6) ** 2;
  return 0.06 * Math.min(8, (d / 1.0) ** 3);
}

function walkSpeed(d: number, elderly: boolean, night: boolean): number {
  const v0 = (elderly ? 0.7 : 1.2) * (night ? 0.8 : 1);
  const lim = elderly ? WALK_LIMIT.elder : WALK_LIMIT.adult;
  return v0 * Math.max(0.2, 1 - d / (lim + 0.25)); // m/秒
}

function carSpeed(d: number): number {
  return 8 * (d < 0.05 ? 1 : Math.max(0.25, 1 - d / 0.4));
}

function spawnThrough(s: SimState) {
  const north = s.rng() < 0.5;
  const start = north ? idx(UNDERPASS_X, 0) : idx(UNDERPASS_X, GH - 1);
  s.agents.push({
    id: s.agents.length,
    house: null,
    persons: s.rng() < 0.3 ? 2 : 1,
    elderly: false,
    mode: "car",
    dest: north ? "south" : "north",
    state: "moving",
    departAt: s.t,
    cell: start,
    frac: 0,
    next: -1,
    aware: false,
    stalled: false,
    survival: 1,
    maxWadeDepth: 0,
    trappedHome: false,
    arrivedAt: NaN,
    lastPlan: -Infinity,
  });
}

function addRisk(s: SimState, a: Agent, lambda: number, kind: "home" | "walk" | "car") {
  if (lambda <= 0) return;
  const before = a.survival;
  a.survival *= Math.exp(-lambda * DT_MIN);
  const r = (before - a.survival) * a.persons;
  if (kind === "home") s.riskHome += r;
  else if (kind === "walk") s.riskWalk += r;
  else s.riskCar += r;
}

export function step(s: SimState) {
  const p = s.params;
  const t = s.t;

  // 通り抜ける車
  if (t < p.throughUntil) s.throughAcc += (p.throughPerHour / 60) * DT_MIN;
  while (s.throughAcc >= 1) {
    s.throughAcc -= 1;
    spawnThrough(s);
  }

  for (const a of s.agents) {
    if (a.state === "gone" || a.state === "arrived") continue;
    const d = depthAt(s.flood, a.cell, t);

    if (a.state === "home" || a.state === "gaveUp") {
      const h = a.house as House;
      if (t >= a.departAt && a.state === "home") {
        a.state = "moving";
        if (a.mode === "car") a.cell = nearestRoad(s, h.cell);
        a.next = -1;
      } else {
        if (d > INDOOR_SAFE_DEPTH[h.type]) a.trappedHome = true;
        addRisk(s, a, hazardHome(h.type, d, a.elderly), "home");
        continue;
      }
    }

    // 移動中・立ち往生
    if (a.mode === "walk") {
      a.maxWadeDepth = Math.max(a.maxWadeDepth, d);
      addRisk(s, a, hazardWalk(d, a.elderly, p.night), "walk");
    } else {
      if (d >= CAR_STALL && !a.stalled) a.stalled = true;
      addRisk(s, a, hazardCar(d), "car");
      if (a.stalled) {
        // 1 m より浅ければ車を捨てて歩き出す
        if (d < 0.9) {
          a.mode = "walk";
          a.dest = a.house ? a.dest : "north";
          a.frac = 0;
          a.next = -1;
        } else {
          a.state = "stuck";
          continue;
        }
      }
    }

    if (a.next < 0 || t - a.lastPlan >= 3) {
      const n = nextCell(s, a);
      a.lastPlan = t;
      if (n === -2) {
        a.state = a.house ? "arrived" : "gone";
        a.arrivedAt = t;
        continue;
      }
      if (n === -1) {
        // 道がない: まだ家の前なら避難をあきらめて家に戻る。外なら立ち往生
        if (a.house && a.cell === a.house.cell && a.frac === 0) {
          a.state = "gaveUp";
          a.departAt = Infinity;
        } else {
          a.state = "stuck";
        }
        a.next = -1;
        continue;
      }
      if (n !== a.next) a.frac = 0;
      a.next = n;
      a.state = "moving";
    }

    // 車: 冠水した道に入る手前で、気づいて引き返すか
    if (a.mode === "car" && !a.aware && a.frac === 0) {
      const dn = depthAt(s.flood, a.next, t);
      if (dn > 0.2) {
        if (s.rng() < p.noticeProb * (p.night ? 0.7 : 1)) {
          a.aware = true;
          a.next = -1;
          continue;
        }
      }
    }

    const dn = depthAt(s.flood, a.next, t);
    const dm = Math.max(d, dn) * 0.5 + d * 0.5;
    const v = a.mode === "walk" ? walkSpeed(dm, a.elderly, p.night) : carSpeed(dm);
    a.frac += (v * DT_MIN * 60) / CELL_M;
    if (a.frac >= 1) {
      a.cell = a.next;
      a.frac = 0;
      a.next = -1;
      // 着いたかどうかは次の手番で判定
      a.lastPlan = -Infinity;
    }
  }

  s.t = t + DT_MIN;
  if (Math.floor(s.t + 1e-9) > Math.floor(t + 1e-9)) record(s);
}

function record(s: SimState) {
  const tm = Math.round(s.t);
  if (s.series.length > 0 && s.series[s.series.length - 1].t === tm) return;
  let outside = 0;
  for (const a of s.agents) {
    if (a.state !== "moving" && a.state !== "stuck") continue;
    if (depthAt(s.flood, a.cell, s.t) >= 0.1) outside += a.persons;
  }
  s.series.push({
    t: tm,
    rain: rainAt(s.params.flood.rain, tm),
    outside,
    risk: s.riskHome + s.riskWalk + s.riskCar,
    hollowCm: Math.round(depthAt(s.flood, s.town.hollow, tm) * 100),
    underpassCm: Math.round(depthAt(s.flood, s.town.underpass[2], tm) * 100),
  });
}

export function isFinished(s: SimState): boolean {
  return s.t >= s.params.flood.durationMin - 1e-9;
}

export function runToEnd(s: SimState): SimState {
  while (!isFinished(s)) step(s);
  return s;
}

/** 描画用: 時刻 t の 1 マスの深さ */
export function currentDepth(s: SimState, cell: number): number {
  return depthAt(s.flood, cell, s.t);
}

/** 描画用: 動いている人の位置 (マス単位の連続座標) */
export function agentPos(a: Agent): [number, number] {
  const x0 = cx(a.cell) + 0.5;
  const y0 = cy(a.cell) + 0.5;
  if (a.next < 0 || a.frac <= 0) return [x0, y0];
  return [x0 + (cx(a.next) + 0.5 - x0) * a.frac, y0 + (cy(a.next) + 0.5 - y0) * a.frac];
}

export interface SimStats {
  t: number;
  /** 命を落とすおそれ (期待値, 人) */
  risk: number;
  riskHome: number;
  riskWalk: number;
  riskCar: number;
  /** 30 cm 以上の水の中を歩いた人 */
  waded: number;
  /** 水につかって止まった車 (住民 + 通り抜け) */
  stalledCars: number;
  /** 浸水した 1 階・半地下に残った人 */
  trappedHome: number;
  /** いま外で水の中にいる人 */
  outside: number;
  /** 避難先に着いた人 */
  arrived: number;
  /** 動き出した人 */
  departed: number;
  /** 水に阻まれて避難をあきらめた人 */
  gaveUp: number;
  /** 立ち往生している人 */
  stuck: number;
}

export function getStats(s: SimState): SimStats {
  let waded = 0;
  let stalledCars = 0;
  let trappedHome = 0;
  let arrived = 0;
  let departed = 0;
  let gaveUp = 0;
  let stuck = 0;
  for (const a of s.agents) {
    if (a.maxWadeDepth >= 0.3) waded += a.persons;
    if (a.stalled) stalledCars++;
    if (a.trappedHome) trappedHome += a.persons;
    if (!a.house) continue;
    if (a.state === "arrived") arrived += a.persons;
    if (a.state === "gaveUp") gaveUp += a.persons;
    if (a.state === "stuck") stuck += a.persons;
    if (a.state !== "home" && a.state !== "gaveUp") departed += a.persons;
  }
  const last = s.series[s.series.length - 1];
  return {
    t: s.t,
    risk: s.riskHome + s.riskWalk + s.riskCar,
    riskHome: s.riskHome,
    riskWalk: s.riskWalk,
    riskCar: s.riskCar,
    waded,
    stalledCars,
    trappedHome,
    outside: last ? last.outside : 0,
    arrived,
    departed,
    gaveUp,
    stuck,
  };
}

export interface AggregateStats {
  risk: number;
  riskHome: number;
  riskWalk: number;
  riskCar: number;
  waded: number;
  stalledCars: number;
  trappedHome: number;
  departed: number;
  gaveUp: number;
}

/** 乱数を変えて runs 回まわした平均 (水の動きは同じ。世帯の顔ぶれ・出発の遅れ・車の判断が変わる) */
export function aggregate(params: SimParams, policy: PolicyId, runs: number): AggregateStats {
  const acc: AggregateStats = { risk: 0, riskHome: 0, riskWalk: 0, riskCar: 0, waded: 0, stalledCars: 0, trappedHome: 0, departed: 0, gaveUp: 0 };
  for (let r = 0; r < runs; r++) {
    const st = getStats(runToEnd(createSim({ ...params, seed: params.seed + r * 7919 }, policy)));
    for (const k of Object.keys(acc) as (keyof AggregateStats)[]) acc[k] += st[k];
  }
  for (const k of Object.keys(acc) as (keyof AggregateStats)[]) acc[k] /= runs;
  return acc;
}

/** 町の人口 (住民のみ) の目安を返す */
export function townSummary(): { households: number; byType: Record<HouseType, number>; inZone: number } {
  const town = getTown();
  const byType: Record<HouseType, number> = { two: 0, one: 0, aptUp: 0, aptLow: 0, base: 0 };
  let inZone = 0;
  for (const h of town.houses) {
    byType[h.type]++;
    if (h.inZone) inZone++;
  }
  return { households: town.houses.length, byType, inZone };
}
