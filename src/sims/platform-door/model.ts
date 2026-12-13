/**
 * ホームドアの整備順のシミュレーション: 純粋な計算モデル。
 *
 * ある都市の鉄道網 (放射状の数本の路線と、その駅) を作り、1 か月ずつ進める。
 * 毎月の予算が貯まったら、方針が決めた順番で次の番線にホームドアを付ける。
 * 転落・列車との接触事故・突き落としは、最初に 20 年分の「起きかけた出来事」を決めておき、
 * その番線にホームドアがあれば (効き目の確率で) 防がれる。
 * 同じ seed なら駅も出来事も同じで、方針が違うのは「どこにいつドアが付くか」だけになる。
 * 描画や React に依存しない。
 */

export type LineKind = "subway" | "commuter" | "long";

export interface LineInfo {
  kind: LineKind;
  angle: number;
  stations: number[];
}

export interface Station {
  id: number;
  line: number;
  /** 路線の中での位置 (0 が都心のターミナル) */
  idx: number;
  /** 描画用の座標 (0〜1) */
  x: number;
  y: number;
  /** 1 日の乗降人員 (万人) */
  pax: number;
  /** 番線の数 */
  tracks: number;
  /** ホームが狭い */
  narrow: boolean;
  /** ホームが曲がっている (列車とすき間・見通しが悪い) */
  curve: boolean;
  /** 夜に酔った人が多い (繁華街) */
  nightlife: boolean;
  /** 速い列車が止まらずに通過する */
  passing: boolean;
  /** 1 番線にホームドアを付ける費用 (億円) */
  costPerTrack: number;
  /** 列車と接触したときに亡くなる確率 */
  deathP: number;
}

/** 1 番線。ホームドアはこの単位で付ける */
export interface Unit {
  station: number;
  /** 1 番線あたりの乗降人員 (万人 / 日) */
  pax: number;
  /** 転落 (接触なし) の起こりやすさの重み */
  wFall: number;
  /** 列車との接触事故の起こりやすさの重み */
  wContact: number;
}

export interface NetworkSpec {
  /** 路線の種類の並び (この順に放射状に並べる) */
  kinds: LineKind[];
  /** ターミナルの乗降人員 (万人 / 日) の目安 */
  hubPax: number;
  /** 都心から離れると乗降人員が e 分の 1 になる駅数 */
  decay: number;
  /** どの駅にもいる最低限の乗降人員 (万人 / 日) */
  floorPax: number;
  /** 路線あたりの駅数 (通勤線) */
  stationsPerLine: number;
}

export interface SimParams {
  years: number;
  /** 最初の年 (4 月始まり) */
  startYear: number;
  network: NetworkSpec;
  /** ドアがひとつもない場合の、網全体の列車との接触事故 (件 / 年) */
  contactsPerYear: number;
  /** ドアがひとつもない場合の、網全体の転落 (列車と接触しなかったもの、件 / 年) */
  fallsPerYear: number;
  /** 突き落とし (件 / 年)。どの駅にもドアがない場合 */
  attacksPerYear: number;
  /** 突き落とそうとする人のうち、ドアのない駅を選び直す人の割合 */
  displacement: number;
  /** 1 年の予算 (億円)。ここから維持費も払う */
  budget: number;
  /** 1 番線あたりの維持費 (億円 / 年) */
  maintPerTrack: number;
  /** 最初からドアが付いている割合をどう決めるか */
  initial: "metro" | "local";
  seed: number;
}

export type OrderRule = "busy" | "record" | "cheap" | "value" | "line" | "none";

export interface Policy {
  name: string;
  order: OrderRule;
  /** 費用の倍率 (簡易型や一括発注で安くなる) */
  costScale: number;
  /** ドアが事故を防ぐ確率 */
  eff: number;
  /** 維持費の倍率 */
  maintScale: number;
}

/** 突き落としに遭った人が亡くなる確率 (入ってくる列車を狙うので高い) */
const ATTACK_DEATH_P = 0.6;
/** ふつうの (止まる列車の) 接触事故で亡くなる確率 */
const BASE_DEATH_P = 0.25;
/** 通過列車との接触事故で亡くなる確率 */
const PASSING_DEATH_P = 0.6;
/** 「事故の多い駅から」の方針が見る過去の年数 */
export const HISTORY_YEARS = 5;
/** 一般的なホームドアが防ぐ確率 */
export const DOOR_EFF = 0.95;

export interface Event {
  unit: number;
  kind: "fall" | "contact";
  /** これがドアの効き目より小さければ防がれる */
  block: number;
  /** これが死亡確率より小さければ亡くなる */
  die: number;
}

export interface Attack {
  /** 最初に選ぶ番線 (人の多さで選ぶ) を決める一様乱数 */
  pick: number;
  /** ドアがあったときに選び直すかどうか */
  det: number;
  /** 選び直す番線を決める一様乱数 */
  repick: number;
  die: number;
}

export interface World {
  stations: Station[];
  lines: LineInfo[];
  units: Unit[];
  /** 最初からドアが付いている番線 */
  initial: boolean[];
  /** 過去 HISTORY_YEARS 年に各駅で記録された事故の点数 (接触 ×10 + 転落) */
  history: number[];
  /** 月ごとの起きかけた出来事 */
  events: Event[][];
  attacks: Attack[][];
  /** 番線ごとの 1 か月あたりの接触事故の期待値 (ドアなし) */
  contactRate: number[];
  /** 番線ごとの 1 か月あたりの転落の期待値 (ドアなし) */
  fallRate: number[];
}

export interface SeriesPoint {
  m: number;
  /** 番線ベースの整備率 (%) */
  coverTracks: number;
  /** 乗降人員ベースで、ドアのある番線を使う人の割合 (%) */
  coverPax: number;
  /** この時点のドアの配置での、1 年あたりの事故死の期待値 */
  deathRate: number;
  /** 期待値で数えた累計の事故死 */
  cumDeathsExp: number;
  /** 実際に起きた累計の死者 (事故 + 突き落とし) */
  cumDeaths: number;
}

export interface SimLogEvent {
  month: number;
  kind: "install" | "contact" | "death" | "attack" | "averted" | "displaced";
  station: number;
  text: string;
}

export interface SimState {
  params: SimParams;
  policy: Policy;
  world: World;
  month: number;
  installed: Uint8Array;
  /** 付けた月 (初めからなら −1、未設置なら Infinity) */
  installedAt: number[];
  queue: number[];
  queuePos: number;
  pool: number;
  spentInstall: number;
  spentMaint: number;
  falls: number;
  fallsBlocked: number;
  contacts: number;
  contactsBlocked: number;
  deaths: number;
  attacks: number;
  attacksAverted: number;
  attacksDisplaced: number;
  attackDeaths: number;
  cumDeathsExp: number;
  /** ドアを足さなかった場合の累計事故死の期待値 (比較用) */
  baselineDeathsExp: number;
  series: SeriesPoint[];
  log: SimLogEvent[];
  /** 最近の出来事の位置 (描画用) */
  flashes: { month: number; station: number; kind: "contact" | "death" | "attack" | "blocked" }[];
}

export interface SimStats {
  month: number;
  coverTracks: number;
  coverPax: number;
  installedTracks: number;
  totalTracks: number;
  falls: number;
  fallsBlocked: number;
  contacts: number;
  contactsBlocked: number;
  deaths: number;
  attacks: number;
  attacksAverted: number;
  attacksDisplaced: number;
  attackDeaths: number;
  deathsExp: number;
  /** ドアを足さなかった場合と比べて減った事故死の期待値 */
  savedExp: number;
  spentInstall: number;
  spentMaint: number;
  /** いまのドアの配置での、1 年あたりの事故死の見込み */
  deathRate: number;
}

// ── 乱数 ──

export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rng: () => number): number {
  const u = Math.max(1e-9, rng());
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function poisson(rng: () => number, lambda: number): number {
  if (lambda <= 0) return 0;
  if (lambda > 30) return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * gauss(rng)));
  const L = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  for (;;) {
    p *= rng();
    if (p <= L) return k;
    k++;
  }
}

/** 累積の重みから 1 つ選ぶ (u は 0〜1) */
function pickCum(cum: number[], u: number): number {
  const total = cum[cum.length - 1];
  const target = u * total;
  let lo = 0;
  let hi = cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] > target) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

// ── 鉄道網を作る ──

const KIND_STATIONS: Record<LineKind, number> = { subway: 0.6, commuter: 1, long: 0.8 };

export function buildNetwork(params: SimParams, rng: () => number): { stations: Station[]; lines: LineInfo[] } {
  const spec = params.network;
  const stations: Station[] = [];
  const lines: LineInfo[] = [];
  const nLines = spec.kinds.length;
  spec.kinds.forEach((kind, li) => {
    const angle = -Math.PI / 2 + (li / nLines) * Math.PI * 2 + 0.2;
    const n = Math.max(6, Math.round(spec.stationsPerLine * KIND_STATIONS[kind]));
    const reach = kind === "subway" ? 0.24 : kind === "long" ? 0.42 : 0.38;
    const info: LineInfo = { kind, angle, stations: [] };
    for (let i = 0; i < n; i++) {
      const r = 0.08 + (i / (n - 1)) * reach;
      const th = angle + 0.35 * r;
      const hub = i === 0;
      // 中距離線は駅の間隔が広く、都心から離れても大きな駅が残る
      const decay = spec.decay * (kind === "long" ? 1.6 : kind === "subway" ? 0.8 : 1);
      const transfer = !hub && rng() < 0.1;
      let pax = spec.hubPax * Math.exp(-i / decay) * Math.exp(0.45 * gauss(rng));
      pax = (hub ? spec.hubPax * (0.8 + 0.4 * rng()) : pax) * (transfer ? 2.5 : 1) + spec.floorPax * (0.5 + rng());
      pax = Math.round(pax * 10) / 10;
      const tracks = hub ? 6 : pax >= 15 ? 4 : transfer && pax >= 6 ? 4 : 2;
      const passing = kind !== "subway" && !hub && !transfer && pax < 8 && rng() < (kind === "long" ? 0.7 : 0.5);
      const narrow = rng() < (kind === "subway" ? 0.3 : 0.2);
      const curve = rng() < 0.15;
      const nightlife = rng() < (i < 5 ? 0.3 : 0.08);
      let cost = 2.0 * Math.exp(0.3 * gauss(rng));
      if (kind === "long") cost *= 2.2;
      if (kind === "subway") cost *= 0.8;
      if (pax >= 15) cost *= 1.3;
      if (narrow) cost *= 1.3;
      const deathP = passing ? PASSING_DEATH_P : BASE_DEATH_P + (kind === "long" ? 0.1 : 0);
      const id = stations.length;
      stations.push({
        id,
        line: li,
        idx: i,
        x: 0.5 + r * Math.cos(th),
        y: 0.5 + r * Math.sin(th),
        pax,
        tracks,
        narrow,
        curve,
        nightlife,
        passing,
        costPerTrack: Math.round(cost * 100) / 100,
        deathP,
      });
      info.stations.push(id);
    }
    lines.push(info);
  });
  return { stations, lines };
}

/** 方針に依存しない世界 (駅と、20 年分の起きかけた出来事) を作る */
export function drawWorld(params: SimParams): World {
  const rng = makeRng(params.seed);
  const { stations, lines } = buildNetwork(params, rng);

  const units: Unit[] = [];
  for (const s of stations) {
    const per = s.pax / s.tracks;
    const fallRisk = (s.nightlife ? 2 : 1) * (s.narrow ? 1.3 : 1) * (s.curve ? 1.2 : 1);
    const contactRisk =
      (s.nightlife ? 1.5 : 1) * (s.narrow ? 1.5 : 1) * (s.curve ? 1.4 : 1) * (s.passing ? 1.8 : 1);
    for (let k = 0; k < s.tracks; k++) units.push({ station: s.id, pax: per, wFall: per * fallRisk, wContact: per * contactRisk });
  }

  // 最初からドアが付いている番線
  const rngInit = makeRng(params.seed * 31 + 7);
  const initial: boolean[] = [];
  for (const s of stations) {
    const kind = lines[s.line].kind;
    let p: number;
    if (params.initial === "metro") {
      if (kind === "subway") p = 1;
      else if (kind === "commuter") p = s.pax >= 12 ? 0.8 : 0.1;
      else p = s.pax >= 25 ? 0.4 : 0.02;
    } else {
      p = s.idx === 0 ? 0.5 : 0;
    }
    const has = rngInit() < p;
    for (let k = 0; k < s.tracks; k++) initial.push(has);
  }

  const totalFall = units.reduce((a, u) => a + u.wFall, 0);
  const totalContact = units.reduce((a, u) => a + u.wContact, 0);
  const fallRate = units.map((u) => (params.fallsPerYear / 12) * (u.wFall / totalFall));
  const contactRate = units.map((u) => (params.contactsPerYear / 12) * (u.wContact / totalContact));
  const cumFall: number[] = [];
  const cumContact: number[] = [];
  let af = 0;
  let ac = 0;
  for (const u of units) {
    af += u.wFall;
    ac += u.wContact;
    cumFall.push(af);
    cumContact.push(ac);
  }

  // 過去の記録 (ドアが付いていた番線では、事故はほぼ起きていない)
  const rngHist = makeRng(params.seed * 17 + 3);
  const history = new Array(stations.length).fill(0);
  for (let m = 0; m < HISTORY_YEARS * 12; m++) {
    const nf = poisson(rngHist, params.fallsPerYear / 12);
    for (let i = 0; i < nf; i++) {
      const u = pickCum(cumFall, rngHist());
      if (!initial[u]) history[units[u].station] += 1;
    }
    const nc = poisson(rngHist, params.contactsPerYear / 12);
    for (let i = 0; i < nc; i++) {
      const u = pickCum(cumContact, rngHist());
      if (!initial[u]) history[units[u].station] += 10;
    }
  }

  const rngEv = makeRng(params.seed * 7 + 1);
  const months = params.years * 12;
  const events: Event[][] = [];
  const attacks: Attack[][] = [];
  for (let m = 0; m < months; m++) {
    const list: Event[] = [];
    const nf = poisson(rngEv, params.fallsPerYear / 12);
    for (let i = 0; i < nf; i++) list.push({ unit: pickCum(cumFall, rngEv()), kind: "fall", block: rngEv(), die: rngEv() });
    const nc = poisson(rngEv, params.contactsPerYear / 12);
    for (let i = 0; i < nc; i++)
      list.push({ unit: pickCum(cumContact, rngEv()), kind: "contact", block: rngEv(), die: rngEv() });
    events.push(list);
    const na = poisson(rngEv, params.attacksPerYear / 12);
    const al: Attack[] = [];
    for (let i = 0; i < na; i++) al.push({ pick: rngEv(), det: rngEv(), repick: rngEv(), die: rngEv() });
    attacks.push(al);
  }

  return { stations, lines, units, initial, history, events, attacks, contactRate, fallRate };
}

// ── 整備の順番 ──

function unitCost(world: World, policy: Policy, u: number): number {
  return world.stations[world.units[u].station].costPerTrack * policy.costScale;
}

/** 方針の順番に、まだドアのない番線を並べる */
export function buildQueue(world: World, policy: Policy): number[] {
  const todo: number[] = [];
  world.units.forEach((_, i) => {
    if (!world.initial[i]) todo.push(i);
  });
  const st = (u: number) => world.stations[world.units[u].station];
  const tie = (a: number, b: number) => a - b;
  switch (policy.order) {
    case "none":
      return [];
    case "busy":
      return todo.sort((a, b) => st(b).pax - st(a).pax || tie(a, b));
    case "record":
      return todo.sort(
        (a, b) => world.history[st(b).id] - world.history[st(a).id] || st(b).pax - st(a).pax || tie(a, b),
      );
    case "cheap":
      return todo.sort((a, b) => st(a).costPerTrack - st(b).costPerTrack || st(b).pax - st(a).pax || tie(a, b));
    case "value": {
      // 駅の作り (狭い・曲がっている・通過列車・繁華街) と人の多さから見込んだ「防げる死者 ÷ 費用」
      const v = (u: number) => (world.contactRate[u] * st(u).deathP) / st(u).costPerTrack;
      return todo.sort((a, b) => v(b) - v(a) || tie(a, b));
    }
    case "line": {
      // 残りの人が多い路線から、都心側の駅から順に 1 本ずつ仕上げる
      const remainPax = world.lines.map(() => 0);
      for (const u of todo) remainPax[st(u).line] += world.units[u].pax;
      const lineRank = world.lines.map((_, i) => i).sort((a, b) => remainPax[b] - remainPax[a] || a - b);
      const rankOf = new Map(lineRank.map((l, r) => [l, r]));
      return todo.sort(
        (a, b) => rankOf.get(st(a).line)! - rankOf.get(st(b).line)! || st(a).idx - st(b).idx || tie(a, b),
      );
    }
  }
}

// ── 進める ──

function effOf(s: SimState, u: number): number {
  if (!s.installed[u]) return 0;
  return s.world.initial[u] ? DOOR_EFF : s.policy.eff;
}

/** いまのドアの配置での、1 か月あたりの事故死の期待値 */
function deathRateMonth(s: SimState): number {
  const w = s.world;
  let r = 0;
  for (let u = 0; u < w.units.length; u++) {
    r += w.contactRate[u] * (1 - effOf(s, u)) * w.stations[w.units[u].station].deathP;
  }
  return r;
}

function baselineRateMonth(world: World): number {
  let r = 0;
  for (let u = 0; u < world.units.length; u++) {
    if (world.initial[u]) r += world.contactRate[u] * (1 - DOOR_EFF) * world.stations[world.units[u].station].deathP;
    else r += world.contactRate[u] * world.stations[world.units[u].station].deathP;
  }
  return r;
}

function coverage(s: SimState): { tracks: number; pax: number } {
  const w = s.world;
  let n = 0;
  let p = 0;
  let pt = 0;
  for (let u = 0; u < w.units.length; u++) {
    pt += w.units[u].pax;
    if (s.installed[u]) {
      n++;
      p += w.units[u].pax;
    }
  }
  return { tracks: (n / w.units.length) * 100, pax: (p / pt) * 100 };
}

export function createSim(params: SimParams, policy: Policy, world: World = drawWorld(params)): SimState {
  const installed = new Uint8Array(world.units.length);
  const installedAt: number[] = world.units.map(() => Infinity);
  world.initial.forEach((v, i) => {
    if (v) {
      installed[i] = 1;
      installedAt[i] = -1;
    }
  });
  const s: SimState = {
    params,
    policy,
    world,
    month: 0,
    installed,
    installedAt,
    queue: buildQueue(world, policy),
    queuePos: 0,
    pool: 0,
    spentInstall: 0,
    spentMaint: 0,
    falls: 0,
    fallsBlocked: 0,
    contacts: 0,
    contactsBlocked: 0,
    deaths: 0,
    attacks: 0,
    attacksAverted: 0,
    attacksDisplaced: 0,
    attackDeaths: 0,
    cumDeathsExp: 0,
    baselineDeathsExp: 0,
    series: [],
    log: [],
    flashes: [],
  };
  const cov = coverage(s);
  s.series.push({
    m: 0,
    coverTracks: cov.tracks,
    coverPax: cov.pax,
    deathRate: deathRateMonth(s) * 12,
    cumDeathsExp: 0,
    cumDeaths: 0,
  });
  return s;
}

export function isFinished(s: SimState): boolean {
  return s.month >= s.params.years * 12;
}

function stationName(s: SimState, id: number): string {
  const st = s.world.stations[id];
  const kind = s.world.lines[st.line].kind;
  const label = kind === "subway" ? "地下鉄" : kind === "long" ? "中距離線" : "通勤線";
  return `${label}${String.fromCharCode(65 + st.line)}-${st.idx + 1} 駅`;
}

export function describeStation(s: SimState, id: number): string {
  return stationName(s, id);
}

/** 1 か月進める */
export function step(s: SimState): void {
  if (isFinished(s)) return;
  const m = s.month;
  const w = s.world;
  const p = s.params;

  // 予算と維持費
  let installedCount = 0;
  for (let u = 0; u < s.installed.length; u++) installedCount += s.installed[u];
  const newCount = installedCount - w.initial.filter(Boolean).length;
  const initCount = installedCount - newCount;
  const maint = (p.maintPerTrack * (initCount + newCount * s.policy.maintScale)) / 12;
  s.pool += p.budget / 12 - maint;
  s.spentMaint += maint;

  // 順番どおりに付ける (費用が貯まるまで次の番線は待つ)
  while (s.queuePos < s.queue.length) {
    const u = s.queue[s.queuePos];
    const c = unitCost(w, s.policy, u);
    if (s.pool < c) break;
    s.pool -= c;
    s.spentInstall += c;
    s.installed[u] = 1;
    s.installedAt[u] = m;
    s.queuePos++;
    const sid = w.units[u].station;
    const prev = s.log[s.log.length - 1];
    if (!(prev && prev.kind === "install" && prev.station === sid)) {
      s.log.push({ month: m, kind: "install", station: sid, text: `${stationName(s, sid)}にホームドア` });
    }
  }

  // 転落と接触事故
  for (const ev of w.events[m]) {
    const eff = effOf(s, ev.unit);
    const blocked = ev.block < eff;
    const sid = w.units[ev.unit].station;
    if (ev.kind === "fall") {
      if (blocked) s.fallsBlocked++;
      else s.falls++;
      continue;
    }
    if (blocked) {
      s.contactsBlocked++;
      s.flashes.push({ month: m, station: sid, kind: "blocked" });
      continue;
    }
    s.contacts++;
    const died = ev.die < w.stations[sid].deathP;
    if (died) {
      s.deaths++;
      s.flashes.push({ month: m, station: sid, kind: "death" });
      s.log.push({ month: m, kind: "death", station: sid, text: `${stationName(s, sid)}で接触事故、死亡` });
    } else {
      s.flashes.push({ month: m, station: sid, kind: "contact" });
    }
  }

  // 突き落とし
  if (w.attacks[m].length > 0) {
    const cumAll: number[] = [];
    const cumOpen: number[] = [];
    let a = 0;
    let b = 0;
    for (let u = 0; u < w.units.length; u++) {
      a += w.units[u].pax;
      b += s.installed[u] ? 0 : w.units[u].pax;
      cumAll.push(a);
      cumOpen.push(b);
    }
    for (const at of w.attacks[m]) {
      let u = pickCum(cumAll, at.pick);
      let sid = w.units[u].station;
      if (s.installed[u]) {
        if (at.det < p.displacement && b > 0) {
          u = pickCum(cumOpen, at.repick);
          s.attacksDisplaced++;
          s.log.push({
            month: m,
            kind: "displaced",
            station: w.units[u].station,
            text: `${stationName(s, sid)}はドアがあり、${stationName(s, w.units[u].station)}が狙われた`,
          });
          sid = w.units[u].station;
        } else {
          s.attacksAverted++;
          s.log.push({ month: m, kind: "averted", station: sid, text: `${stationName(s, sid)}の突き落としをドアが防いだ` });
          continue;
        }
      }
      s.attacks++;
      s.flashes.push({ month: m, station: sid, kind: "attack" });
      if (at.die < ATTACK_DEATH_P) {
        s.attackDeaths++;
        s.log.push({ month: m, kind: "attack", station: sid, text: `${stationName(s, sid)}で突き落とし、死亡` });
      } else {
        s.log.push({ month: m, kind: "attack", station: sid, text: `${stationName(s, sid)}で突き落とし、重傷` });
      }
    }
  }

  s.cumDeathsExp += deathRateMonth(s);
  s.baselineDeathsExp += baselineRateMonth(w);
  s.month++;
  if (s.flashes.length > 80) s.flashes = s.flashes.filter((f) => f.month >= s.month - 12);
  const cov = coverage(s);
  s.series.push({
    m: s.month,
    coverTracks: cov.tracks,
    coverPax: cov.pax,
    deathRate: deathRateMonth(s) * 12,
    cumDeathsExp: s.cumDeathsExp,
    cumDeaths: s.deaths + s.attackDeaths,
  });
}

export function runToEnd(s: SimState): SimState {
  while (!isFinished(s)) step(s);
  return s;
}

export function getStats(s: SimState): SimStats {
  const cov = coverage(s);
  let n = 0;
  for (let u = 0; u < s.installed.length; u++) n += s.installed[u];
  return {
    month: s.month,
    coverTracks: cov.tracks,
    coverPax: cov.pax,
    installedTracks: n,
    totalTracks: s.installed.length,
    falls: s.falls,
    fallsBlocked: s.fallsBlocked,
    contacts: s.contacts,
    contactsBlocked: s.contactsBlocked,
    deaths: s.deaths,
    attacks: s.attacks,
    attacksAverted: s.attacksAverted,
    attacksDisplaced: s.attacksDisplaced,
    attackDeaths: s.attackDeaths,
    deathsExp: s.cumDeathsExp,
    savedExp: s.baselineDeathsExp - s.cumDeathsExp,
    spentInstall: s.spentInstall,
    spentMaint: s.spentMaint,
    deathRate: deathRateMonth(s) * 12,
  };
}

export interface AggregateStats {
  runs: number;
  stats: SimStats;
  /** 10 年目の終わりの整備率 (番線、%) */
  coverTracks10: number;
  /** 10 年目の終わりの利用者カバー率 (%) */
  coverPax10: number;
  /** 10 年目までの事故死の期待値 */
  deathsExp10: number;
}

/** 同じ世界 (seed) で 2 つの方針を runs 回ずつ回して平均する */
export function aggregatePair(params: SimParams, policies: [Policy, Policy], runs: number): [AggregateStats, AggregateStats] {
  const keys = Object.keys(getStats(createSim(params, policies[0]))) as (keyof SimStats)[];
  const acc = policies.map(() => {
    const st = {} as SimStats;
    for (const k of keys) st[k] = 0;
    return { runs, stats: st, coverTracks10: 0, coverPax10: 0, deathsExp10: 0 };
  }) as [AggregateStats, AggregateStats];
  for (let i = 0; i < runs; i++) {
    const p = { ...params, seed: params.seed + i * 7919 };
    const world = drawWorld(p);
    policies.forEach((pol, j) => {
      const s = runToEnd(createSim(p, pol, world));
      const st = getStats(s);
      for (const k of keys) acc[j].stats[k] += st[k] / runs;
      const at10 = s.series[Math.min(s.series.length - 1, 120)];
      acc[j].coverTracks10 += at10.coverTracks / runs;
      acc[j].coverPax10 += at10.coverPax / runs;
      acc[j].deathsExp10 += at10.cumDeathsExp / runs;
    });
  }
  return acc;
}

export function fmtYM(params: SimParams, m: number): string {
  const mm = Math.max(0, m);
  const y = params.startYear + Math.floor((mm + 3) / 12);
  const mo = ((mm + 3) % 12) + 1;
  return `${y} 年 ${mo} 月`;
}
