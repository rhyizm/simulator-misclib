/**
 * ホームドアの整備順のシミュレーション: 純粋な計算モデル。
 *
 * 単位は「月」と「億円」と「万人 / 日」。1 年は 4 月に始まる (年度)。
 * 路線網 (駅・番線・利用者・危ない条件) と、10 年間に起きうる転落・突き落としは
 * 最初に seed から決めてしまう。だから同じ seed なら整備の順番が違っても
 * 「同じ路線網・同じ人が同じ瞬間に落ちかける」世界になり、違いは順番だけから生まれる。
 * 描画や React に依存しない。
 */

export type PolicyId = "none" | "riders" | "cheap" | "record" | "risk" | "mixed";

export interface PolicyInfo {
  id: PolicyId;
  label: string;
  short: string;
  description: string;
}

export const POLICIES: PolicyInfo[] = [
  {
    id: "riders",
    label: "利用者の多い駅から",
    short: "利用者順",
    description: "1 日の利用者が多い駅の番線から順に付ける。国の目標 (10 万人以上の駅を優先) に近いやり方。",
  },
  {
    id: "cheap",
    label: "安く付く番線から",
    short: "安い順",
    description: "工事費の安い番線から順に付ける。同じ予算で「整備した番線の数」がいちばん増える。",
  },
  {
    id: "record",
    label: "事故が多かった番線から",
    short: "事故の実績順",
    description: "直近 3 年に転落や接触が多かった番線から付ける。実績は毎年更新する。",
  },
  {
    id: "risk",
    label: "危なさ ÷ 費用の順",
    short: "危なさ順",
    description: "通過列車・狭いホーム・酔客の多さなどから見込んだ「1 年に亡くなる人の期待値」を工事費で割り、大きい番線から付ける。",
  },
  {
    id: "mixed",
    label: "利用者順 + 全駅に安い対策",
    short: "安い対策も",
    description: "予算の 2 割で、まだ付かない番線に転落検知マットや内方線ブロックを先に入れる。残りでホームドアを利用者順に。",
  },
  {
    id: "none",
    label: "何もしない",
    short: "何もしない",
    description: "比べるための基準。いまあるホームドアだけで 10 年を過ごす。",
  },
];

export function getPolicy(id: PolicyId): PolicyInfo {
  return POLICIES.find((p) => p.id === id) ?? POLICIES[0];
}

export interface SimParams {
  /** 路線の数 */
  lines: number;
  /** 1 路線の駅の数 (1 駅 2 番線) */
  stationsPerLine: number;
  years: number;
  /** ホームドアに使える予算 (億円 / 年) */
  budget: number;
  /** 1 番線あたりの基本の工事費 (億円)。±30% ばらつく */
  baseCost: number;
  /** ホームの補強が要る番線の割合 */
  reinforceShare: number;
  /** 補強の追加費用 (億円) */
  reinforceCost: number;
  /** 扉の位置がそろわない車両が走り、高い昇降式が要る番線の割合 */
  mismatchShare: number;
  /** 昇降式の追加費用 (億円) */
  mismatchCost: number;
  /** 駅の 1 日の利用者の中央値 (万人) */
  riderMedian: number;
  /** 利用者のばらつき (対数正規の σ) */
  riderSigma: number;
  /** ホームが狭い駅の割合 */
  narrowShare: number;
  /** 繁華街にあり夜に酔客が多い駅の割合 (大きい駅ほど多い) */
  drinkShare: number;
  /** 急行・特急が速いまま通過する駅の割合 (小さい駅ほど多い) */
  passShare: number;
  /** 1 万人 / 日あたりの年間転落件数 (ホームドアも対策もないとき) */
  fallPerRider: number;
  /** 転落したとき列車に接触する確率 (通過列車のない駅) */
  contactBase: number;
  /** 1 万人 / 日あたりの年間の突き落とし件数 */
  pushPerRider: number;
  /** この利用者数 (万人 / 日) 以上の駅には最初からホームドアがある */
  startEquippedAbove: number;
  /** 「安い対策も」で安い対策に回す予算の割合 */
  cheapBudgetShare: number;
  seed: number;
}

export interface Platform {
  id: number;
  line: number;
  station: number;
  /** 0 = 上り, 1 = 下り */
  side: 0 | 1;
  /** この番線の 1 日の利用者 (万人) */
  riders: number;
  narrow: boolean;
  drink: boolean;
  pass: boolean;
  cost: number;
  /** 転落の年間件数の期待値 (何もないとき) */
  fallRate: number;
  pushRate: number;
  /** 転落したとき列車に接触する確率 */
  pContact: number;
  /** 接触したとき亡くなる確率 */
  pDeath: number;
  /** ホームドアが使えるようになる月 (Infinity = まだ) */
  doorAt: number;
  /** 工事を決めた月 */
  orderedAt: number;
  cheapAt: number;
  // 集計
  falls: number;
  contacts: number;
  deaths: number;
  /** 直近の出来事 (描画用) */
  lastFall: number;
  lastContact: number;
  lastDeath: number;
}

export interface Incident {
  /** 起きた月 (小数) */
  t: number;
  p: number;
  kind: "fall" | "push";
  /** 対策で防げたかどうかを決める乱数 */
  uKeep: number;
  uContact: number;
  uDeath: number;
}

export interface SeriesPoint {
  m: number;
  /** その時点の設備で 1 年に亡くなる人の見込み */
  expDeaths: number;
  contacts: number;
  deaths: number;
  doors: number;
}

export interface LogItem {
  t: number;
  kind: "fall" | "contact" | "death" | "build";
  text: string;
}

export interface SimState {
  params: SimParams;
  policy: PolicyId;
  platforms: Platform[];
  incidents: Incident[];
  /** 次に処理する incidents の添字 */
  next: number;
  /** 前年までの 3 年間の出来事 (番線ごと、事故の実績順で使う) */
  history: number[][];
  /** 今年度の出来事 (番線ごと) */
  thisYear: number[];
  bank: number;
  cheapBank: number;
  spent: number;
  month: number;
  falls: number;
  contacts: number;
  deaths: number;
  pushes: number;
  /** ホームドアで防げた転落 */
  prevented: number;
  series: SeriesPoint[];
  log: LogItem[];
}

export interface SimStats {
  month: number;
  falls: number;
  contacts: number;
  deaths: number;
  doors: number;
  /** 全番線の数 */
  total: number;
  /** ホームドアのある番線の利用者の割合 */
  coverage: number;
  expDeaths: number;
  spent: number;
  prevented: number;
}

/** ホームドアがあっても防げない転落 (扉の隙間、乗り降りの踏み外し) の割合 */
export const DOOR_FALL_LEFT = 0.05;
/** ホームドアがあるときの接触の起きやすさ (扉が開いているあいだだけ) */
export const DOOR_CONTACT_MULT = 0.2;
/** ホームドアがあっても突き落としが起きる割合 */
export const DOOR_PUSH_LEFT = 0.03;
/** 安い対策 (転落検知マット・内方線ブロック・見守り) の工事費 (億円 / 番線) */
export const CHEAP_COST = 0.3;
/** 安い対策で転落が残る割合 */
export const CHEAP_FALL_LEFT = 0.8;
/** 安い対策があるときの接触の起きやすさ (検知して列車を止める) */
export const CHEAP_CONTACT_MULT = 0.6;
/** 突き落とされたとき列車に接触する確率と、亡くなる確率 */
const PUSH_CONTACT = 0.5;
const PUSH_DEATH = 0.5;

/** 再現できる乱数 (mulberry32) */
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

/** 指数分布で次の出来事までの時間を引き、[0, months) に起きる時刻を並べる */
function poissonTimes(rng: () => number, ratePerMonth: number, from: number, months: number): number[] {
  const out: number[] = [];
  if (ratePerMonth <= 0) return out;
  let t = from;
  for (;;) {
    t += -Math.log(Math.max(1e-12, rng())) / ratePerMonth;
    if (t >= from + months) break;
    out.push(t);
  }
  return out;
}

/** 路線網をつくる。方針には依存しない */
export function buildNetwork(params: SimParams): Platform[] {
  const rng = makeRng(params.seed);
  const out: Platform[] = [];
  let id = 0;
  for (let l = 0; l < params.lines; l++) {
    for (let s = 0; s < params.stationsPerLine; s++) {
      const stationRiders = Math.min(90, params.riderMedian * Math.exp(params.riderSigma * gauss(rng)));
      // 大きい駅ほど繁華街、小さい駅ほど急行が通過する
      const big = Math.min(1, Math.log(stationRiders / params.riderMedian + 1) / Math.log(8));
      const narrow = rng() < params.narrowShare;
      const drink = rng() < params.drinkShare * (0.4 + 1.6 * big);
      const pass = rng() < params.passShare * (1.7 - 1.5 * big);
      const reinforce = rng() < params.reinforceShare;
      const mismatch = rng() < params.mismatchShare;
      for (const side of [0, 1] as const) {
        const riders = stationRiders / 2;
        // 片側は反対側より少しだけ混む
        const r = riders * (side === 0 ? 1.1 : 0.9);
        let cost = params.baseCost * (0.7 + 0.6 * rng());
        if (reinforce) cost += params.reinforceCost;
        if (mismatch) cost += params.mismatchCost;
        // 小さい駅でも工事費は大きく下がらない (固定費)
        const fallRate = params.fallPerRider * r * (narrow ? 1.8 : 1) * (drink ? 2.2 : 1);
        const pContact = Math.min(0.5, params.contactBase * (pass ? 3.5 : 1) * (narrow ? 1.3 : 1));
        const pDeath = pass ? 0.65 : 0.3;
        out.push({
          id: id++,
          line: l,
          station: s,
          side,
          riders: r,
          narrow,
          drink,
          pass,
          cost,
          fallRate,
          pushRate: params.pushPerRider * r,
          pContact,
          pDeath,
          doorAt: stationRiders >= params.startEquippedAbove ? -1 : Infinity,
          orderedAt: stationRiders >= params.startEquippedAbove ? -1 : Infinity,
          cheapAt: Infinity,
          falls: 0,
          contacts: 0,
          deaths: 0,
          lastFall: -99,
          lastContact: -99,
          lastDeath: -99,
        });
      }
    }
  }
  return out;
}

/** 起きうる出来事を前もって全部決める (対策がなにもない世界での候補) */
export function drawIncidents(params: SimParams, platforms: Platform[], from: number, months: number, salt: number): Incident[] {
  const rng = makeRng(params.seed * 31 + salt);
  const out: Incident[] = [];
  for (const p of platforms) {
    for (const t of poissonTimes(rng, p.fallRate / 12, from, months)) {
      out.push({ t, p: p.id, kind: "fall", uKeep: rng(), uContact: rng(), uDeath: rng() });
    }
    for (const t of poissonTimes(rng, p.pushRate / 12, from, months)) {
      out.push({ t, p: p.id, kind: "push", uKeep: rng(), uContact: rng(), uDeath: rng() });
    }
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

export function hasDoor(p: Platform, t: number): boolean {
  return t >= p.doorAt;
}

export function hasCheap(p: Platform, t: number): boolean {
  return t >= p.cheapAt;
}

/** その時点の設備で、その番線で 1 年に亡くなる人の期待値 */
export function expectedDeaths(p: Platform, t: number): number {
  const door = hasDoor(p, t);
  const cheap = !door && hasCheap(p, t);
  const fallLeft = door ? DOOR_FALL_LEFT : cheap ? CHEAP_FALL_LEFT : 1;
  const cMult = door ? DOOR_CONTACT_MULT : cheap ? CHEAP_CONTACT_MULT : 1;
  const pushLeft = door ? DOOR_PUSH_LEFT : 1;
  return (
    p.fallRate * fallLeft * Math.min(1, p.pContact * cMult) * p.pDeath +
    p.pushRate * pushLeft * PUSH_CONTACT * PUSH_DEATH
  );
}

/** 何も対策がないときの期待値 (危なさ順の並べ替えに使う) */
function baseRisk(p: Platform): number {
  return p.fallRate * p.pContact * p.pDeath + p.pushRate * PUSH_CONTACT * PUSH_DEATH;
}

function totalExpected(s: SimState, t: number): number {
  let sum = 0;
  for (const p of s.platforms) sum += expectedDeaths(p, t);
  return sum;
}

function doorCount(s: SimState, t: number): number {
  let n = 0;
  for (const p of s.platforms) if (hasDoor(p, t)) n++;
  return n;
}

export function createSim(params: SimParams, policy: PolicyId): SimState {
  const platforms = buildNetwork(params);
  const months = params.years * 12;
  const incidents = drawIncidents(params, platforms, 0, months, 1);
  // 始める前の 3 年間の実績 (いまあるホームドアのもとで)
  const past = drawIncidents(params, platforms, -36, 36, 2);
  const history: number[][] = [[], [], []];
  for (let k = 0; k < 3; k++) history[k] = new Array(platforms.length).fill(0);
  for (const inc of past) {
    const p = platforms[inc.p];
    const kept = hasDoor(p, inc.t) ? inc.uKeep < (inc.kind === "fall" ? DOOR_FALL_LEFT : DOOR_PUSH_LEFT) : true;
    if (!kept) continue;
    const yearIdx = Math.min(2, Math.floor((inc.t + 36) / 12));
    history[yearIdx][inc.p]++;
  }
  const s: SimState = {
    params,
    policy,
    platforms,
    incidents,
    next: 0,
    history,
    thisYear: new Array(platforms.length).fill(0),
    bank: 0,
    cheapBank: 0,
    spent: 0,
    month: 0,
    falls: 0,
    contacts: 0,
    deaths: 0,
    pushes: 0,
    prevented: 0,
    series: [],
    log: [],
  };
  s.series.push({ m: 0, expDeaths: totalExpected(s, 0), contacts: 0, deaths: 0, doors: doorCount(s, 0) });
  return s;
}

/** その方針で、まだホームドアのない番線を工事する順に並べる */
export function priorityOrder(s: SimState): Platform[] {
  const left = s.platforms.filter((p) => p.orderedAt === Infinity);
  const rec = (p: Platform) => s.history[0][p.id] + s.history[1][p.id] + s.history[2][p.id];
  switch (s.policy) {
    case "cheap":
      return left.sort((a, b) => a.cost - b.cost || b.riders - a.riders);
    case "record":
      return left.sort((a, b) => rec(b) - rec(a) || b.riders - a.riders);
    case "risk":
      return left.sort((a, b) => baseRisk(b) / b.cost - baseRisk(a) / a.cost);
    case "riders":
    case "mixed":
      return left.sort((a, b) => b.riders - a.riders);
    default:
      return [];
  }
}

function pushLog(s: SimState, item: LogItem) {
  s.log.push(item);
  if (s.log.length > 30) s.log.shift();
}

export function stationName(p: Platform): string {
  return `${"ABCDEFGH"[p.line] ?? "?"}線 ${p.station + 1} 駅 ${p.side === 0 ? "上り" : "下り"}`;
}

/** 年度のはじめ: 予算を積み、順番どおりに発注する */
function planYear(s: SimState) {
  const y = Math.floor(s.month / 12);
  const t0 = s.month;
  if (s.policy === "none") return;
  const cheapPart = s.policy === "mixed" ? s.params.cheapBudgetShare : 0;
  s.bank += s.params.budget * (1 - cheapPart);
  s.cheapBank += s.params.budget * cheapPart;

  // 安い対策: 危なさの大きい番線から
  if (cheapPart > 0) {
    const cand = s.platforms
      .filter((p) => p.orderedAt === Infinity && p.cheapAt === Infinity)
      .sort((a, b) => baseRisk(b) - baseRisk(a));
    for (const p of cand) {
      if (s.cheapBank < CHEAP_COST) break;
      s.cheapBank -= CHEAP_COST;
      s.spent += CHEAP_COST;
      p.cheapAt = t0 + 2;
    }
    // 全部に入れ終わったら、残りはホームドアへ回す
    if (cand.every((p) => p.cheapAt !== Infinity)) {
      s.bank += s.cheapBank;
      s.cheapBank = 0;
    }
  }

  const order = priorityOrder(s);
  const bought: Platform[] = [];
  for (const p of order) {
    if (p.cost > s.bank) break;
    s.bank -= p.cost;
    s.spent += p.cost;
    bought.push(p);
  }
  // 発注した番線は 3〜12 か月目に順に使えるようになる
  bought.forEach((p, i) => {
    p.orderedAt = t0;
    p.doorAt = t0 + 3 + Math.floor((9 * (i + 1)) / (bought.length + 1));
  });
  if (bought.length > 0) {
    pushLog(s, { t: t0, kind: "build", text: `${2027 + y} 年度: ${bought.length} 番線を発注` });
  }
}

export function isFinished(s: SimState): boolean {
  return s.month >= s.params.years * 12;
}

/** 1 か月進める */
export function step(s: SimState): void {
  if (isFinished(s)) return;
  if (s.month % 12 === 0) planYear(s);
  const end = s.month + 1;
  while (s.next < s.incidents.length && s.incidents[s.next].t < end) {
    const inc = s.incidents[s.next++];
    const p = s.platforms[inc.p];
    const door = hasDoor(p, inc.t);
    const cheap = !door && hasCheap(p, inc.t);
    let contactP: number;
    let deathP: number;
    if (inc.kind === "fall") {
      const left = door ? DOOR_FALL_LEFT : cheap ? CHEAP_FALL_LEFT : 1;
      if (inc.uKeep >= left) {
        if (door) s.prevented++;
        continue;
      }
      contactP = Math.min(1, p.pContact * (door ? DOOR_CONTACT_MULT : cheap ? CHEAP_CONTACT_MULT : 1));
      deathP = p.pDeath;
    } else {
      if (door && inc.uKeep >= DOOR_PUSH_LEFT) {
        s.prevented++;
        continue;
      }
      s.pushes++;
      contactP = PUSH_CONTACT;
      deathP = PUSH_DEATH;
    }
    p.falls++;
    s.falls++;
    p.lastFall = inc.t;
    // 実績は年ごとに数える (事故の実績順が使う)
    s.thisYear[p.id]++;
    if (inc.uContact < contactP) {
      p.contacts++;
      s.contacts++;
      p.lastContact = inc.t;
      if (inc.uDeath < deathP) {
        p.deaths++;
        s.deaths++;
        p.lastDeath = inc.t;
        pushLog(s, { t: inc.t, kind: "death", text: `${stationName(p)}で${inc.kind === "push" ? "突き落とし" : "転落"}、列車に接触し死亡` });
      } else {
        pushLog(s, { t: inc.t, kind: "contact", text: `${stationName(p)}で${inc.kind === "push" ? "突き落とし" : "転落"}、列車に接触 (負傷)` });
      }
    }
  }
  s.month = end;
  // 年度が変わったら実績の窓をずらす
  if (s.month % 12 === 0) {
    s.history.shift();
    s.history.push(s.thisYear);
    s.thisYear = new Array(s.platforms.length).fill(0);
  }
  s.series.push({
    m: s.month,
    expDeaths: totalExpected(s, s.month),
    contacts: s.contacts,
    deaths: s.deaths,
    doors: doorCount(s, s.month),
  });
}

export function runToEnd(s: SimState): SimState {
  while (!isFinished(s)) step(s);
  return s;
}

export function getStats(s: SimState): SimStats {
  let riders = 0;
  let covered = 0;
  for (const p of s.platforms) {
    riders += p.riders;
    if (hasDoor(p, s.month)) covered += p.riders;
  }
  return {
    month: s.month,
    falls: s.falls,
    contacts: s.contacts,
    deaths: s.deaths,
    doors: doorCount(s, s.month),
    total: s.platforms.length,
    coverage: riders > 0 ? covered / riders : 0,
    expDeaths: totalExpected(s, s.month),
    spent: s.spent,
    prevented: s.prevented,
  };
}

export interface AggregateStats {
  runs: number;
  falls: number;
  contacts: number;
  deaths: number;
  doors: number;
  coverage: number;
  /** 10 年間の死亡の期待値の合計 (乱数の当たり外れを除いた値) */
  expDeathsTotal: number;
  /** 最後の年の、1 年あたりの死亡の見込み */
  expDeathsEnd: number;
  spent: number;
}

export function aggregate(params: SimParams, policy: PolicyId, runs: number): AggregateStats {
  const acc: AggregateStats = {
    runs,
    falls: 0,
    contacts: 0,
    deaths: 0,
    doors: 0,
    coverage: 0,
    expDeathsTotal: 0,
    expDeathsEnd: 0,
    spent: 0,
  };
  for (let i = 0; i < runs; i++) {
    const s = runToEnd(createSim({ ...params, seed: params.seed + i * 7919 }, policy));
    const st = getStats(s);
    acc.falls += st.falls / runs;
    acc.contacts += st.contacts / runs;
    acc.deaths += st.deaths / runs;
    acc.doors += st.doors / runs;
    acc.coverage += st.coverage / runs;
    acc.spent += st.spent / runs;
    acc.expDeathsEnd += st.expDeaths / runs;
    let sum = 0;
    for (let k = 1; k < s.series.length; k++) sum += s.series[k].expDeaths / 12;
    acc.expDeathsTotal += sum / runs;
  }
  return acc;
}

export interface PolicyCompareRow {
  id: PolicyId;
  doors: number;
  coverage: number;
  /** 何もしない場合と比べて防げた死亡 (10 年間、期待値) */
  saved: number;
  /** 1 億円あたりに防げた死亡 */
  savedPerOku: number;
}

/** すべての方針を同じ路線網で比べる (期待値なので少ない試行回数でも安定する) */
export function comparePolicies(params: SimParams, runs: number): PolicyCompareRow[] {
  const base = aggregate(params, "none", runs);
  return POLICIES.filter((p) => p.id !== "none").map((p) => {
    const a = aggregate(params, p.id, runs);
    const saved = base.expDeathsTotal - a.expDeathsTotal;
    return {
      id: p.id,
      doors: a.doors,
      coverage: a.coverage,
      saved,
      savedPerOku: a.spent > 0 ? saved / a.spent : 0,
    };
  });
}
