/**
 * 宅配便の受け取り方のシミュレーション: 純粋な計算モデル。
 *
 * 単位は「個 (荷物)」「世帯」「分」。ドライバー 1 人が受け持つ配達エリアの 1 日を動かす。
 * エリアは 10 × 12 マスの街区で、戸建ては 1 マスに 1 世帯、マンションは 2 × 2 マスに何十戸かが入る。
 * ドライバーは 8:00 に荷物を積み、午前 (9:00〜)・午後 (14:00〜)・夜 (18:00〜) の 3 便で、
 * 決まった順路 (行ごとに折り返す) に沿って世帯を回る。
 * 世帯は「対面で受け取る」か、置き配・宅配ボックス・コンビニなどの「多様な受取方法」を選んでいて、
 * 在宅かどうかは便ごとに確率で決まる。対面で留守なら不在票を入れて再配達になる。
 * 描画や React に依存しないので、ブラウザでも Node のテストでも同じコードが動く。
 */

/** 世帯の受け取り方: 対面 / 置き配 / 宅配ボックス / コンビニ・ロッカー受け取り */
export type Method = "face" | "okihai" | "box" | "pickup";

/** 暮らし方: 共働き・単身 (昼は留守がち) / 在宅が多い (高齢・子育て・在宅勤務) */
export type Lifestyle = "away" | "home";

export type PolicyId = "now" | "notify" | "standard" | "boxes" | "all";

export interface Policy {
  id: PolicyId;
  label: string;
  short: string;
  description: string;
}

export const POLICIES: Policy[] = [
  {
    id: "now",
    label: "いまのまま",
    short: "いまのまま",
    description: "受け取り方は世帯がそれぞれ選ぶ。選んでいない世帯は対面で、留守なら不在票を入れる。",
  },
  {
    id: "notify",
    label: "配達前に通知",
    short: "事前通知",
    description: "配達の前にアプリで知らせ、留守になる人の一部がその場で置き配や夜の時間指定に切り替える。",
  },
  {
    id: "standard",
    label: "置き配を標準に",
    short: "置き配が標準",
    description: "何も選んでいない世帯は置き配にする (申し出た人だけ対面)。置き配を禁じているマンションは対面のまま。",
  },
  {
    id: "boxes",
    label: "宅配ボックスを倍に",
    short: "ボックス倍増",
    description: "マンションの宅配ボックスを倍にし、対面だった戸建ての 3 割にも宅配ボックスを付ける。",
  },
  {
    id: "all",
    label: "全部のせ",
    short: "全部のせ",
    description: "置き配を標準にし、配達前に通知し、宅配ボックスも倍にする。",
  },
];

export function getPolicy(id: PolicyId): Policy {
  return POLICIES.find((p) => p.id === id) ?? POLICIES[0];
}

function hasNotify(p: PolicyId) {
  return p === "notify" || p === "all";
}
function hasStandard(p: PolicyId) {
  return p === "standard" || p === "all";
}
function hasBoxes(p: PolicyId) {
  return p === "boxes" || p === "all";
}

export const COLS = 10;
export const ROWS = 12;
/** 便: 午前 / 午後 / 夜 */
export const ROUND_START = [9 * 60, 14 * 60, 18 * 60];
/** この時刻を過ぎたら、回りきれなかった分を次の便へ回す */
export const ROUND_CUTOFF = [12 * 60, 17 * 60 + 30, 21 * 60];
export const ROUND_NAMES = ["午前", "午後", "夜"];
export const DAY_START = 8 * 60;
export const DAY_END = 21 * 60 + 30;

export interface SimParams {
  /** マンションの棟数 (0〜6)。1 棟は 2 × 2 マス */
  buildings: number;
  /** 1 棟あたりの戸数 */
  unitsPerBuilding: number;
  /** マンション以外のマスに戸建てが建っている割合 */
  houseFill: number;
  /** 1 日に届く荷物の数 */
  parcels: number;
  /** 共働き・単身など、昼は留守がちな世帯の割合 (戸建て)。マンションはこれより 15 ポイント多い */
  awayShare: number;
  /** 便ごとの在宅確率 [午前, 午後, 夜] */
  homeProbAway: [number, number, number];
  homeProbHome: [number, number, number];
  /** 置き配・宅配ボックス・コンビニなどを選んでいる世帯の割合 */
  diverseShare: number;
  /** 多様な受取方法を選ぶのが「留守がちな世帯から」である度合い (0 = 無関係, 1 = 留守がちな順) */
  selection: number;
  /** 置き配を認めているマンションの割合 */
  aptOkihaiAllowed: number;
  /** マンション 1 棟あたりの宅配ボックスの数 */
  lockersPerBuilding: number;
  /** 朝の時点で、宅配ボックスがすでに埋まっている割合 (前日までの荷物・取り忘れ) */
  lockerInitOcc: number;
  /** 時間帯指定のある荷物の割合 (対面の世帯で) */
  timeSpecShare: number;
  /** 冷蔵・代引き・高額品など、対面でしか渡せない荷物の割合 */
  faceOnlyShare: number;
  /** 不在票を見て当日の夜に再配達を頼む人の割合 (残りは翌日以降) */
  sameDayRequest: number;
  /** 事前通知を見て、留守になる人がその場で受け取り方を変える割合 */
  notifyResponse: number;
  /** 置き配が標準のとき、対面を申し出る世帯の割合 */
  optOutShare: number;
  /** 置き配 1 個あたりの盗難の確率 (戸建て)。マンションの玄関前はこの 1/4 */
  theftRate: number;
  /** 置き配 1 個あたり、雨や汚れで傷む確率 (戸建て) */
  damageRate: number;
  /** 置き配 1 個あたり、置き場所の間違い (誤配) の確率 */
  misplaceRate: number;
  /** 隣のマスへ移るのにかかる時間 (分)。郊外ほど長い */
  cellMin: number;
  durationMin: number;
  seed: number;
}

export interface Household {
  id: number;
  /** マンションなら棟の番号、戸建てなら -1 */
  building: number;
  lifestyle: Lifestyle;
  method: Method;
  /** マス上の位置 (描画用、0〜COLS, 0〜ROWS の実数) */
  x: number;
  y: number;
  /** 順路での順番 */
  route: number;
  /** その日の便ごとの在宅 */
  home: [boolean, boolean, boolean];
  /** 戸建ての宅配ボックスを今日すでに使ったか */
  boxUsed: boolean;
}

export interface Building {
  id: number;
  /** 左上のマス */
  c: number;
  r: number;
  okihaiAllowed: boolean;
  lockers: number;
  /** 埋まっている宅配ボックスの持ち主 (世帯 id。前日からの分は -1) */
  lockerOwners: number[];
}

export type ParcelState = "wait" | "done" | "pickup" | "nextDay";

/** 届け方 (成功したとき) */
export type Delivered = "face" | "okihai" | "box" | "pickup" | "";

export interface Parcel {
  id: number;
  hh: number;
  faceOnly: boolean;
  /** 時間帯指定の便 (-1 なら指定なし) */
  timeSpec: number;
  state: ParcelState;
  /** 届けた方法 */
  via: Delivered;
  /** 不在で持ち戻った回数 */
  fails: number;
  /** 事前通知で受け取り方を変えたか */
  switched: boolean;
  tDone: number;
}

export type EventKind = "ok" | "okihai" | "box" | "fail" | "trouble";

export interface DeliveryEvent {
  t: number;
  hh: number;
  kind: EventKind;
}

export interface SeriesPoint {
  /** 時刻 (分, 0:00 起点) */
  t: number;
  delivered: number;
  fails: number;
}

export interface Driver {
  x: number;
  y: number;
  /** この時刻まで今の作業 */
  busyUntil: number;
  round: number;
  /** この便で回る世帯 (順路順) */
  queue: number[];
  /** 最後にいたマンション (同じ棟なら車を動かさない) */
  lastBuilding: number;
  /** この便のコンビニ・ロッカーへの持ち込みを済ませたか */
  pickupDone: boolean;
  finished: boolean;
  tEnd: number;
}

export interface SimState {
  policy: PolicyId;
  params: SimParams;
  t: number;
  households: Household[];
  buildings: Building[];
  parcels: Parcel[];
  /** 便ごとに、その便で届ける荷物 (id) */
  roundParcels: number[][];
  driver: Driver;
  delivered: number;
  deliveredBy: Record<Exclude<Delivered, "">, number>;
  /** 不在で持ち戻った回数 (= 再配達になった数) */
  fails: number;
  /** 宅配ボックスが満杯で入れられなかった回数 */
  lockerFull: number;
  /** 不在の世帯で使った時間 (分) */
  wastedMin: number;
  nextDay: number;
  /** 事前通知で受け取り方を変えた荷物 */
  switched: number;
  theft: number;
  damage: number;
  misplace: number;
  /** 事故の期待値 (まれなので、集計では実際に起きた数ではなくこちらを使う) */
  expTheft: number;
  expDamage: number;
  expMisplace: number;
  events: DeliveryEvent[];
  series: SeriesPoint[];
  rng: () => number;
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

export const DT = 0.5;

/** 1 件あたりの作業時間 (分) */
export const SERVICE = {
  /** 呼び鈴を押して手渡し、受領 */
  face: 1.0,
  /** 呼び鈴を押して待ち、不在票を書いて入れる */
  absent: 1.6,
  /** マンションのオートロックで呼び出して応答がない */
  absentApt: 0.9,
  /** 置いて写真を撮る */
  okihai: 0.6,
  /** 宅配ボックスに入れる */
  box: 0.6,
  /** マンションの玄関まで上がって戻る */
  aptWalk: 1.3,
  /** 同じ世帯への 2 個目以降 */
  extra: 0.2,
  /** 車を止めて降りる */
  park: 0.5,
  /** コンビニ・ロッカーへの持ち込み */
  pickupStop: 3,
  pickupPer: 0.2,
};

/** マンションを置くマス (左上) */
const BUILDING_SLOTS: [number, number][] = [
  [1, 1],
  [6, 1],
  [3, 4],
  [7, 6],
  [1, 8],
  [5, 9],
];

function routeIndex(c: number, r: number): number {
  return r * COLS + (r % 2 === 0 ? c : COLS - 1 - c);
}

/** 戸建ての「留守がち」の度合い (0〜1) */
function awayness(p: SimParams, lifestyle: Lifestyle): number {
  const hp = lifestyle === "away" ? p.homeProbAway : p.homeProbHome;
  return 1 - (hp[0] + hp[1] + hp[2]) / 3;
}

function buildArea(p: SimParams, policy: PolicyId, rng: () => number) {
  const buildings: Building[] = [];
  const occupied = new Set<string>();
  for (let i = 0; i < Math.min(p.buildings, BUILDING_SLOTS.length); i++) {
    const [c, r] = BUILDING_SLOTS[i];
    for (let dc = 0; dc < 2; dc++) for (let dr = 0; dr < 2; dr++) occupied.add(`${c + dc},${r + dr}`);
    const lockers = Math.round(p.lockersPerBuilding * (hasBoxes(policy) ? 2 : 1));
    buildings.push({ id: i, c, r, okihaiAllowed: rng() < p.aptOkihaiAllowed, lockers, lockerOwners: [] });
  }
  const households: Household[] = [];
  const mk = (building: number, x: number, y: number, route: number, apt: boolean): Household => {
    const awayP = Math.min(1, p.awayShare + (apt ? 0.15 : 0));
    return {
      id: households.length,
      building,
      lifestyle: rng() < awayP ? "away" : "home",
      method: "face",
      x,
      y,
      route,
      home: [false, false, false],
      boxUsed: false,
    };
  };
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const b = buildings.find((bb) => bb.c === c && bb.r === r);
      if (b) {
        const units = p.unitsPerBuilding;
        const side = Math.ceil(Math.sqrt(units));
        for (let u = 0; u < units; u++) {
          const ux = c + 0.2 + ((u % side) + 0.5) * (1.6 / side);
          const uy = r + 0.35 + (Math.floor(u / side) + 0.5) * (1.45 / side);
          // 同じ棟の中は順路の番号を少しずつずらすだけ (まとめて回る)
          households.push(mk(b.id, ux, uy, routeIndex(c, r) + u / 1000, true));
        }
        continue;
      }
      if (occupied.has(`${c},${r}`)) continue;
      if (rng() < p.houseFill) households.push(mk(-1, c + 0.5, r + 0.5, routeIndex(c, r), false));
    }
  }

  // 多様な受取方法を選ぶ世帯: 「留守がち」の度合いと乱数を selection で混ぜた点数の高い順
  const scored = households.map((h) => ({
    h,
    score: p.selection * (awayness(p, h.lifestyle) + rng() * 0.15) + (1 - p.selection) * rng(),
  }));
  scored.sort((a, b) => b.score - a.score);
  const nDiverse = Math.round(p.diverseShare * households.length);
  scored.forEach(({ h }, i) => {
    const b = h.building >= 0 ? buildings[h.building] : null;
    const u = rng();
    if (i < nDiverse) {
      if (!b) h.method = u < 0.6 ? "okihai" : u < 0.8 ? "box" : "pickup";
      else if (b.okihaiAllowed) h.method = u < 0.45 ? "okihai" : u < 0.8 ? "box" : "pickup";
      else h.method = u < 0.7 ? "box" : "pickup";
      return;
    }
    // 何も選んでいない世帯
    const v = rng();
    if (hasStandard(policy) && (!b || b.okihaiAllowed) && v >= p.optOutShare) {
      h.method = "okihai";
      return;
    }
    if (hasBoxes(policy) && !b && rng() < 0.3) {
      h.method = "box";
      return;
    }
    h.method = "face";
  });

  // 宅配ボックスは朝の時点で一部が埋まっている
  for (const b of buildings) {
    const n = Math.round(b.lockers * p.lockerInitOcc);
    for (let i = 0; i < n; i++) b.lockerOwners.push(-1);
  }
  return { buildings, households };
}

function homeProb(p: SimParams, h: Household, round: number): number {
  return (h.lifestyle === "away" ? p.homeProbAway : p.homeProbHome)[round];
}

export function createSim(params: SimParams, policy: PolicyId): SimState {
  const rng = mulberry32(params.seed);
  const { buildings, households } = buildArea(params, policy, rng);
  for (const h of households) {
    h.home = [0, 1, 2].map((r) => rng() < homeProb(params, h, r)) as [boolean, boolean, boolean];
  }
  // 荷物: 世帯をランダムに選ぶ (同じ世帯に何個も届くこともある)
  const parcels: Parcel[] = [];
  const roundParcels: number[][] = [[], [], []];
  for (let i = 0; i < params.parcels; i++) {
    const hh = Math.floor(rng() * households.length);
    const h = households[hh];
    const faceOnly = rng() < params.faceOnlyShare;
    let timeSpec = -1;
    // 対面で受け取る人 (と対面でしか渡せない荷物) の一部は、家にいる便を指定する
    if ((h.method === "face" || faceOnly) && rng() < params.timeSpecShare) {
      const hp = h.lifestyle === "away" ? params.homeProbAway : params.homeProbHome;
      timeSpec = hp[2] >= hp[0] ? 2 : rng() < 0.5 ? 0 : 1;
    }
    const pc: Parcel = {
      id: i,
      hh,
      faceOnly,
      timeSpec,
      state: "wait",
      via: "",
      fails: 0,
      switched: false,
      tDone: -1,
    };
    parcels.push(pc);
    if (h.method === "pickup" && !faceOnly) {
      pc.state = "pickup";
      roundParcels[0].push(i);
    } else {
      roundParcels[timeSpec >= 0 ? timeSpec : 0].push(i);
    }
  }
  const s: SimState = {
    policy,
    params,
    t: DAY_START,
    households,
    buildings,
    parcels,
    roundParcels,
    driver: {
      x: 0,
      y: -0.6,
      busyUntil: ROUND_START[0],
      round: -1,
      queue: [],
      lastBuilding: -2,
      pickupDone: false,
      finished: false,
      tEnd: DAY_START,
    },
    delivered: 0,
    deliveredBy: { face: 0, okihai: 0, box: 0, pickup: 0 },
    fails: 0,
    lockerFull: 0,
    wastedMin: 0,
    nextDay: 0,
    switched: 0,
    theft: 0,
    damage: 0,
    misplace: 0,
    expTheft: 0,
    expDamage: 0,
    expMisplace: 0,
    events: [],
    series: [{ t: DAY_START, delivered: 0, fails: 0 }],
    rng,
  };
  return s;
}

function okihaiPossible(s: SimState, h: Household): boolean {
  if (h.building < 0) return true;
  return s.buildings[h.building].okihaiAllowed;
}

/** 便の始まり: 宅配ボックスの取り出し、事前通知での切り替え、回る世帯の並べ替え */
function startRound(s: SimState, round: number) {
  const p = s.params;
  const d = s.driver;
  d.round = round;
  d.pickupDone = false;
  d.lastBuilding = -2;
  // 家にいる人は宅配ボックスから荷物を取り出す。前日からの分も少しずつ空く
  for (const b of s.buildings) {
    b.lockerOwners = b.lockerOwners.filter((owner) =>
      owner < 0 ? s.rng() >= 0.35 : !s.households[owner].home[round],
    );
  }
  for (const h of s.households) if (h.building < 0 && h.home[round]) h.boxUsed = false;

  // 配達前の通知: この便で留守になる人の一部が、置き配か夜の時間指定に切り替える
  if (hasNotify(s.policy)) {
    const keep: number[] = [];
    for (const id of s.roundParcels[round]) {
      const pc = s.parcels[id];
      const h = s.households[pc.hh];
      // 対面の世帯と、マンションで宅配ボックスを頼りにしている世帯 (満杯なら持ち戻りになる) が対象
      const target = h.method === "face" || (h.method === "box" && h.building >= 0) || pc.faceOnly;
      if (pc.state !== "wait" || h.home[round] || !target || pc.switched || pc.timeSpec === round) {
        keep.push(id);
        continue;
      }
      if (s.rng() >= p.notifyResponse) {
        keep.push(id);
        continue;
      }
      pc.switched = true;
      s.switched++;
      if (!pc.faceOnly && okihaiPossible(s, h)) {
        keep.push(id);
      } else if (round < 2) {
        pc.timeSpec = 2;
        s.roundParcels[2].push(id);
      } else {
        // 夜も留守なので翌日に変える (再配達ではなく日時の変更)
        pc.state = "nextDay";
        s.nextDay++;
      }
    }
    s.roundParcels[round] = keep;
  }

  const hhSet = new Set<number>();
  for (const id of s.roundParcels[round]) {
    const pc = s.parcels[id];
    if (pc.state === "wait") hhSet.add(pc.hh);
  }
  d.queue = [...hhSet].sort((a, b) => s.households[a].route - s.households[b].route);
}

function addEvent(s: SimState, hh: number, kind: EventKind) {
  s.events.push({ t: s.t, hh, kind });
}

/** 置き配したあとの事故 (盗難・雨濡れ・置き場所違い) */
function okihaiRisk(s: SimState, h: Household) {
  const p = s.params;
  const apt = h.building >= 0;
  const u = s.rng();
  const theft = p.theftRate * (apt ? 0.25 : 1);
  const damage = p.damageRate * (apt ? 0.1 : 1);
  s.expTheft += theft;
  s.expDamage += damage;
  s.expMisplace += p.misplaceRate;
  if (u < theft) {
    s.theft++;
    addEvent(s, h.id, "trouble");
  } else if (u < theft + damage) {
    s.damage++;
    addEvent(s, h.id, "trouble");
  } else if (u < theft + damage + p.misplaceRate) {
    s.misplace++;
    addEvent(s, h.id, "trouble");
  }
}

function deliver(s: SimState, pc: Parcel, via: Exclude<Delivered, "">) {
  pc.state = "done";
  pc.via = via;
  pc.tDone = s.t;
  s.delivered++;
  s.deliveredBy[via]++;
}

/** 世帯 1 軒を訪ねる。かかった時間 (分) を返す */
function visit(s: SimState, hhId: number): number {
  const p = s.params;
  const d = s.driver;
  const h = s.households[hhId];
  const round = d.round;
  const apt = h.building >= 0;
  const b = apt ? s.buildings[h.building] : null;

  // 移動
  let time = 0;
  if (!(apt && d.lastBuilding === h.building)) {
    const dist = Math.abs(h.x - d.x) + Math.abs(h.y - d.y);
    time += SERVICE.park + dist * p.cellMin;
  }
  const driveTime = time;
  d.lastBuilding = apt ? h.building : -1;
  d.x = h.x;
  d.y = h.y;

  const mine = s.roundParcels[round].filter((id) => s.parcels[id].hh === hhId && s.parcels[id].state === "wait");
  let walked = false;
  let n = 0;
  let anyFail = false;
  const kinds = new Set<EventKind>();
  for (const id of mine) {
    const pc = s.parcels[id];
    const first = n === 0;
    n++;
    const extra = first ? 0 : SERVICE.extra;
    const home = pc.timeSpec === round ? s.rng() < 0.95 : h.home[round];
    const canLeave = !pc.faceOnly;
    const wantsOkihai = canLeave && (h.method === "okihai" || pc.switched) && okihaiPossible(s, h);

    if (wantsOkihai) {
      if (apt && !walked) {
        time += SERVICE.aptWalk;
        walked = true;
      }
      time += SERVICE.okihai + extra;
      deliver(s, pc, "okihai");
      kinds.add("okihai");
      okihaiRisk(s, h);
      continue;
    }
    // 戸建ての宅配ボックス (1 日 1 個まで入る)
    if (canLeave && !apt && h.method === "box" && !h.boxUsed && !home) {
      time += SERVICE.box + extra;
      h.boxUsed = true;
      deliver(s, pc, "box");
      kinds.add("box");
      continue;
    }
    if (home) {
      if (apt && !walked) {
        time += SERVICE.aptWalk;
        walked = true;
      }
      time += SERVICE.face + extra;
      deliver(s, pc, "face");
      kinds.add("ok");
      continue;
    }
    // 留守: マンションなら宅配ボックスに入れる (空いていれば)
    if (canLeave && b) {
      if (b.lockerOwners.length < b.lockers) {
        b.lockerOwners.push(h.id);
        time += SERVICE.box + extra;
        deliver(s, pc, "box");
        kinds.add("box");
        continue;
      }
      s.lockerFull++;
    }
    // 不在票を入れて持ち戻り
    const t0 = apt ? SERVICE.absentApt : SERVICE.absent;
    const tf = first || !anyFail ? t0 : SERVICE.extra;
    time += tf;
    s.wastedMin += tf;
    anyFail = true;
    pc.fails++;
    s.fails++;
    kinds.add("fail");
    if (round < 2 && s.rng() < p.sameDayRequest) {
      pc.timeSpec = 2;
      s.roundParcels[2].push(id);
    } else {
      pc.state = "nextDay";
      s.nextDay++;
    }
  }
  if (anyFail && !kinds.has("ok") && !kinds.has("okihai") && !kinds.has("box")) {
    // 1 個も渡せなかった世帯へは、行くための移動も空振り
    s.wastedMin += driveTime;
  }
  for (const k of kinds) addEvent(s, hhId, k);
  return Math.max(0.3, time);
}

function pickupStop(s: SimState): number {
  const round = s.driver.round;
  let n = 0;
  for (const id of s.roundParcels[round]) {
    const pc = s.parcels[id];
    if (pc.state !== "pickup") continue;
    deliver(s, pc, "pickup");
    n++;
  }
  s.driver.pickupDone = true;
  if (n === 0) return 0;
  s.driver.x = COLS / 2;
  s.driver.y = -0.6;
  s.driver.lastBuilding = -2;
  return SERVICE.pickupStop + n * SERVICE.pickupPer;
}

/** 締め切りを過ぎた便の残りを次の便へ */
function rollOver(s: SimState) {
  const d = s.driver;
  const r = d.round;
  const rest = new Set(d.queue);
  d.queue = [];
  for (const id of s.roundParcels[r]) {
    const pc = s.parcels[id];
    if (pc.state !== "wait" || !rest.has(pc.hh)) continue;
    if (r < 2) s.roundParcels[r + 1].push(id);
    else {
      pc.state = "nextDay";
      s.nextDay++;
    }
  }
}

function driverStep(s: SimState) {
  const d = s.driver;
  if (d.finished) return;
  while (s.t >= d.busyUntil && !d.finished) {
    if (d.round < 0) {
      startRound(s, 0);
      d.busyUntil = Math.max(s.t, ROUND_START[0]);
      continue;
    }
    if (!d.pickupDone) {
      const tm = pickupStop(s);
      if (tm > 0) {
        d.busyUntil = s.t + tm;
        continue;
      }
    }
    if (d.queue.length > 0 && s.t >= ROUND_CUTOFF[d.round]) rollOver(s);
    if (d.queue.length > 0) {
      const hh = d.queue.shift()!;
      d.busyUntil = s.t + visit(s, hh);
      continue;
    }
    // この便は終わり。営業所へ戻る
    d.tEnd = s.t;
    if (d.round >= 2) {
      d.finished = true;
      d.x = 0;
      d.y = -0.6;
      break;
    }
    const next = d.round + 1;
    startRound(s, next);
    d.x = 0;
    d.y = -0.6;
    d.busyUntil = Math.max(s.t + 15, ROUND_START[next]);
  }
}

/** シミュレーションを dt 分進める */
export function step(s: SimState, dt: number = DT) {
  if (isFinished(s)) return;
  driverStep(s);
  s.t = Math.round((s.t + dt) * 1000) / 1000;
  while (s.events.length > 0 && s.t - s.events[0].t > 40) s.events.shift();
  const last = s.series[s.series.length - 1];
  if (s.t - last.t >= 5 - 1e-9) s.series.push({ t: Math.round(s.t), delivered: s.delivered, fails: s.fails });
}

export function isFinished(s: SimState): boolean {
  return s.t >= s.params.durationMin || (s.driver.finished && s.t >= s.driver.tEnd + 5);
}

export function runToEnd(s: SimState): SimState {
  while (!isFinished(s)) step(s, DT);
  return s;
}

export interface SimStats {
  t: number;
  finished: boolean;
  parcels: number;
  delivered: number;
  /** 再配達になった数 (不在で持ち戻った回数) */
  fails: number;
  /** 再配達率 = 持ち戻り回数 / 荷物の数 */
  redeliveryRate: number;
  okihai: number;
  box: number;
  pickup: number;
  face: number;
  lockerFull: number;
  /** ドライバーの仕事の時間 (8:00 から最後の便が終わるまで, 昼休み 1 時間を除く, 分) */
  workMin: number;
  /** 不在の家で使った時間 (分) */
  wastedMin: number;
  nextDay: number;
  switched: number;
  theft: number;
  damage: number;
  misplace: number;
  expTheft: number;
  expDamage: number;
  expMisplace: number;
  /** 置き配や宅配ボックスで届いた割合 (多様な受取方法の利用率に相当) */
  nonFaceShare: number;
}

export function getStats(s: SimState): SimStats {
  const n = s.parcels.length;
  const end = s.driver.finished ? s.driver.tEnd : s.t;
  return {
    t: s.t,
    finished: isFinished(s),
    parcels: n,
    delivered: s.delivered,
    fails: s.fails,
    redeliveryRate: n > 0 ? s.fails / n : 0,
    okihai: s.deliveredBy.okihai,
    box: s.deliveredBy.box,
    pickup: s.deliveredBy.pickup,
    face: s.deliveredBy.face,
    lockerFull: s.lockerFull,
    workMin: Math.max(0, end - DAY_START - 60),
    wastedMin: s.wastedMin,
    nextDay: s.nextDay,
    switched: s.switched,
    theft: s.theft,
    damage: s.damage,
    misplace: s.misplace,
    expTheft: s.expTheft,
    expDamage: s.expDamage,
    expMisplace: s.expMisplace,
    nonFaceShare: s.delivered > 0 ? (s.delivered - s.deliveredBy.face) / s.delivered : 0,
  };
}

export interface AggregateStats {
  runs: number;
  redeliveryRate: number;
  fails: number;
  workMin: number;
  wastedMin: number;
  okihai: number;
  nonFaceShare: number;
  lockerFull: number;
  nextDay: number;
  /** 1 万個あたり (期待値) */
  theftPer10k: number;
  damagePer10k: number;
  misplacePer10k: number;
  /** 受取人の負担になりうる損失 (盗難・雨濡れ, 円 / 1 万個) */
  lossPer10k: number;
}

/** 盗まれた荷物、傷んだ荷物 1 個あたりの損失 (円) */
export const THEFT_YEN = 6000;
export const DAMAGE_YEN = 3000;

/** 乱数を変えて何日も回した平均 */
export function aggregate(params: SimParams, policy: PolicyId, runs: number): AggregateStats {
  let parcels = 0;
  let theft = 0;
  let damage = 0;
  let misplace = 0;
  const acc = {
    redeliveryRate: 0,
    fails: 0,
    workMin: 0,
    wastedMin: 0,
    okihai: 0,
    nonFaceShare: 0,
    lockerFull: 0,
    nextDay: 0,
  };
  for (let i = 0; i < runs; i++) {
    const st = getStats(runToEnd(createSim({ ...params, seed: params.seed + i * 7919 }, policy)));
    parcels += st.parcels;
    theft += st.expTheft;
    damage += st.expDamage;
    misplace += st.expMisplace;
    acc.redeliveryRate += st.redeliveryRate;
    acc.fails += st.fails;
    acc.workMin += st.workMin;
    acc.wastedMin += st.wastedMin;
    acc.okihai += st.okihai;
    acc.nonFaceShare += st.nonFaceShare;
    acc.lockerFull += st.lockerFull;
    acc.nextDay += st.nextDay;
  }
  for (const k of Object.keys(acc) as (keyof typeof acc)[]) acc[k] /= runs;
  const per = parcels > 0 ? 10000 / parcels : 0;
  return {
    runs,
    ...acc,
    theftPer10k: theft * per,
    damagePer10k: damage * per,
    misplacePer10k: misplace * per,
    lossPer10k: (theft * THEFT_YEN + damage * DAMAGE_YEN) * per,
  };
}

export interface SweepPoint {
  share: number;
  redeliveryRate: number;
  workMin: number;
  troublePer10k: number;
}

/** 多様な受取方法を選ぶ世帯の割合を変えたときの平均 */
export function sweepShare(params: SimParams, policy: PolicyId, shares: number[], runs: number): SweepPoint[] {
  return shares.map((share) => {
    const a = aggregate({ ...params, diverseShare: share }, policy, runs);
    return {
      share,
      redeliveryRate: a.redeliveryRate,
      workMin: a.workMin,
      troublePer10k: a.theftPer10k + a.damagePer10k + a.misplacePer10k,
    };
  });
}
