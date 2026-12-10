/**
 * 「第 3 子以降に 1,000 万円」のシミュレーション。
 *
 * 2027 年に 20 歳になる女性 (既定 400 人) を 45 歳まで 25 年間追いかける。
 * 1 人ずつ「結婚する時期」「ほしい子どもの数」「子どもを授かる速さ」を乱数で持ち、
 * 結婚した人だけが子どもを産む (日本では婚外子が約 2% なので無視する)。
 *
 * 1 つの世界の中に、同じ女性の「いまの制度のままの影」を並べて動かす。
 * 影と本人は同じ乱数で動くので、両者の子どもの数の差がそのまま「その方針で増えた子ども」になる。
 * お金を受け取った出生のうち、影の世界でも生まれていた子への分が「もともと生まれていた子に払った分」。
 *
 * お金が効く経路は 2 つ:
 * - 考えを変える (数の効果): ほしい子どもの数に達したとき、次の子にお金が出るなら、
 *   一定の確率で「もう 1 人」にする。確率はお金の大きさに比例 (上限 95%)。
 * - 早める (時期の効果): お金が出る子については、授かる速さ (年あたりの確率) が上がる。
 *   ほしい数は変わらないので、多くは「同じ子が早く生まれる」だけになる。
 *
 * React や DOM には依存しない純粋な TypeScript。
 */

/** 1 ステップ = 0.1 年 */
export const DT = 0.1;
export const START_AGE = 20;
export const END_AGE = 45;
export const YEARS = END_AGE - START_AGE;
export const START_YEAR = 2027;
/** いまの児童手当で、第 3 子が 18 歳までに受け取る総額 (万円、月 3 万円 × 18 年ほど) */
export const CURRENT_THIRD_TOTAL = 650;
/** 18 年に分けて払うお金を、生まれたときの一括と比べてどれだけに感じるか */
export const SPREAD_VALUE = 0.75;
/** 子どもの数の上限 (描画の都合) */
export const MAX_CHILDREN = 6;

export type PolicyKind = "none" | "lump3" | "topup3" | "young3" | "all";

export interface Policy {
  name: string;
  kind: PolicyKind;
}

export interface SimParams {
  women: number;
  /** 1,000 万円 (一括) を示されたとき、「ここまで」と決めていた夫婦が「もう 1 人」にする割合 */
  quantum: number;
  /** 1,000 万円 (一括) が出る子について、授かる速さが何割上がるか */
  tempo: number;
  /** 結婚の起こりやすさの倍率 (1 = いまの日本。生涯未婚が 4 人に 1 人ほど) */
  marriage: number;
  seed: number;
}

export interface Woman {
  id: number;
  /** 結婚する年齢 (しなければ Infinity) */
  marryAge: number;
  /** ほしい子どもの数 (いまの制度のもと) */
  want: number;
  /** 授かりやすさの個人差 (倍率) */
  pace: number;
  /** 「もう 1 人」を考え直すときの乱数 (子どもの数ごと) */
  uReconsider: number[];
}

export interface Twin {
  children: number;
  want: number;
  /** 最後に産んだ年齢 */
  lastBirth: number;
  /** すでに考え直した子どもの数 (同じ段で 2 度は考えない) */
  reconsidered: number;
  /** 子ども 1 人ずつの、生まれた年齢と受け取ったお金 (万円) */
  births: { age: number; paid: number }[];
}

export interface SeriesPoint {
  /** 年 (0 = 2027 年、女性は 20 歳) */
  t: number;
  /** その 1 年に生まれた子ども (方針の世界) */
  births: number;
  /** その 1 年に生まれた子ども (いまの制度のままの影) */
  baseBirths: number;
  /** 方針で増えた子どもの累計 (影との差) */
  extra: number;
  /** 国が払ったお金の累計 (万円) */
  cost: number;
}

export interface SimState {
  params: SimParams;
  policy: Policy;
  women: Woman[];
  /** 方針の世界の女性 */
  pol: Twin[];
  /** 同じ女性の、いまの制度のままの影 */
  base: Twin[];
  /** 「同じ予算を全員に」のときの、1 人あたりの上乗せ (万円) */
  allAmount: number;
  rand: () => number;
  t: number;
  cost: number;
  series: SeriesPoint[];
  yearBirths: number;
  yearBaseBirths: number;
}

// ---- 乱数 ----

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

function pick<T>(rand: () => number, items: [T, number][]): T {
  let r = rand();
  for (const [v, p] of items) {
    if (r < p) return v;
    r -= p;
  }
  return items[items.length - 1][0];
}

// ---- 結婚と出産の起こりやすさ ----

/** 結婚の起こりやすさ (1 年あたり)。29 歳ごろが山 */
export function marriageHazard(age: number, scale: number): number {
  const z = (age - 29) / 5.5;
  return 0.15 * scale * Math.exp(-z * z);
}

/** 年齢による授かりやすさ (32 歳までは 1、44 歳で 0) */
export function fecundity(age: number): number {
  if (age < 32) return 1;
  const x = (age - 32) / 12;
  return x >= 1 ? 0 : 1 - Math.pow(x, 1.3);
}

/** 結婚している人が次の子を授かる速さ (1 年あたり)。前の子から 1 年は 0 */
export function birthHazard(age: number, tw: Twin, pace: number): number {
  if (tw.children >= MAX_CHILDREN) return 0;
  const sinceLast = age - tw.lastBirth;
  if (tw.children > 0 && sinceLast < 1) return 0;
  const f = fecundity(age);
  if (tw.children < tw.want) {
    const base = tw.children === 0 ? 0.45 : 0.38;
    return base * pace * f;
  }
  // ほしい数に達したあとの予定外の妊娠
  return 0.02 * f;
}

/**
 * 子どもを産むときに、いまの制度に上乗せされるお金 (万円)。
 * parity は何人目か (1 から)、age は産むときの年齢。
 */
export function extraAmount(policy: Policy, parity: number, age: number, allAmount: number): number {
  switch (policy.kind) {
    case "none":
      return 0;
    case "lump3":
      return parity >= 3 ? 1000 : 0;
    case "topup3":
      return parity >= 3 ? 1000 - CURRENT_THIRD_TOTAL : 0;
    case "young3": {
      if (parity < 3) return 0;
      // 親が 24 歳以下なら総額 1,000 万円、35 歳で上乗せなし
      const w = Math.max(0, Math.min(1, (35 - age) / (35 - 24)));
      return (1000 - CURRENT_THIRD_TOTAL) * w;
    }
    case "all":
      return allAmount;
  }
}

/** お金の「感じ方」。18 年に分けて払う方針は 0.75 倍に感じる */
export function perceived(policy: Policy, amount: number): number {
  const spread = policy.kind === "topup3" || policy.kind === "young3";
  return amount * (spread ? SPREAD_VALUE : 1);
}

/** 「もう 1 人」にする確率 */
export function reconsiderProb(params: SimParams, value: number): number {
  return Math.min(0.95, (params.quantum * value) / 1000);
}

// ---- 町をつくる ----

export function makeWomen(n: number, seed: number, marriage: number): Woman[] {
  const rand = mulberry32(seed);
  const list: Woman[] = [];
  for (let i = 0; i < n; i++) {
    // 結婚する年齢: 年齢ごとの起こりやすさから逆算 (0.1 年刻み)
    const u = rand();
    let cum = 0;
    let marryAge = Infinity;
    const target = -Math.log(Math.max(1e-12, 1 - u));
    for (let a = START_AGE; a < END_AGE; a += DT) {
      cum += marriageHazard(a + DT / 2, marriage) * DT;
      if (cum >= target) {
        marryAge = a + DT;
        break;
      }
    }
    // ほしい子どもの数 (出生動向基本調査の「予定子ども数」に近い分け方)
    const want = pick(rand, [
      [0, 0.06],
      [1, 0.14],
      [2, 0.55],
      [3, 0.21],
      [4, 0.04],
    ]);
    const pace = Math.exp(0.35 * (rand() + rand() + rand() - 1.5) * 2);
    const uReconsider = Array.from({ length: MAX_CHILDREN + 1 }, () => rand());
    list.push({ id: i, marryAge, want, pace, uReconsider });
  }
  return list;
}

function newTwin(w: Woman): Twin {
  return { children: 0, want: w.want, lastBirth: -Infinity, reconsidered: -1, births: [] };
}

// ---- シミュレーション ----

/** 「同じ予算を全員に」の 1 人あたりの額を、「第 3 子以降に 1,000 万円」と費用が揃うように決める */
function calibrateAllAmount(params: SimParams): number {
  const target = runToEnd(createRaw(params, { name: "", kind: "lump3" }, 0)).cost;
  const base = runToEnd(createRaw(params, { name: "", kind: "none" }, 0));
  let births = base.pol.reduce((s, tw) => s + tw.children, 0);
  let amount = births > 0 ? target / births : 0;
  for (let k = 0; k < 3; k++) {
    const s = runToEnd(createRaw(params, { name: "", kind: "all" }, amount));
    births = s.pol.reduce((a, tw) => a + tw.children, 0);
    if (births > 0) amount = target / births;
  }
  return amount;
}

function createRaw(params: SimParams, policy: Policy, allAmount: number): SimState {
  const women = makeWomen(params.women, params.seed, params.marriage);
  const s: SimState = {
    params,
    policy,
    women,
    pol: women.map(newTwin),
    base: women.map(newTwin),
    allAmount,
    rand: mulberry32(params.seed ^ 0x5bd1e995),
    t: 0,
    cost: 0,
    series: [],
    yearBirths: 0,
    yearBaseBirths: 0,
  };
  return s;
}

export function createSim(params: SimParams, policy: Policy): SimState {
  const allAmount = policy.kind === "all" ? calibrateAllAmount(params) : 0;
  const s = createRaw(params, policy, allAmount);
  s.series.push({ t: 0, births: 0, baseBirths: 0, extra: 0, cost: 0 });
  return s;
}

export function isFinished(s: SimState): boolean {
  return s.t >= YEARS - 1e-9;
}

/** ほしい数に達したとき、次の子にお金が出るなら「もう 1 人」を考える */
function maybeReconsider(s: SimState, w: Woman, tw: Twin, age: number) {
  if (s.policy.kind === "none") return;
  if (tw.children < tw.want || tw.reconsidered >= tw.children) return;
  if (age < w.marryAge) return;
  tw.reconsidered = tw.children;
  const next = tw.children + 1;
  if (next > MAX_CHILDREN) return;
  // 次の子を産むのはだいたい 2 年後と見込んで、そのときにもらえる額で考える
  const amount = extraAmount(s.policy, next, age + 2, s.allAmount);
  if (amount <= 0) return;
  const p = reconsiderProb(s.params, perceived(s.policy, amount));
  if (w.uReconsider[tw.children] < p) tw.want = next;
}

export function step(s: SimState, dt: number = DT) {
  if (isFinished(s)) return;
  const t0 = s.t;
  const age = START_AGE + t0 + dt / 2;
  for (let i = 0; i < s.women.length; i++) {
    const w = s.women[i];
    // 同じ乱数を影と本人の両方に使う
    const u = s.rand();
    if (age < w.marryAge) continue;
    const base = s.base[i];
    const pol = s.pol[i];
    maybeReconsider(s, w, pol, age);

    const hb = birthHazard(age, base, w.pace);
    if (u < 1 - Math.exp(-hb * dt)) {
      base.children++;
      base.lastBirth = age;
      base.births.push({ age, paid: 0 });
      s.yearBaseBirths++;
    }

    let hp = birthHazard(age, pol, w.pace);
    const parity = pol.children + 1;
    const amount = extraAmount(s.policy, parity, age, s.allAmount);
    if (amount > 0 && pol.children < pol.want) {
      hp *= 1 + (s.params.tempo * perceived(s.policy, amount)) / 1000;
    }
    if (u < 1 - Math.exp(-hp * dt)) {
      pol.children++;
      pol.lastBirth = age;
      pol.births.push({ age, paid: amount });
      s.cost += amount;
      s.yearBirths++;
    }
  }
  s.t = Math.min(YEARS, t0 + dt);
  if (Math.floor(s.t + 1e-9) !== Math.floor(t0 + 1e-9)) {
    s.series.push({
      t: Math.round(s.t),
      births: s.yearBirths,
      baseBirths: s.yearBaseBirths,
      extra: totalChildren(s.pol) - totalChildren(s.base),
      cost: s.cost,
    });
    s.yearBirths = 0;
    s.yearBaseBirths = 0;
  }
}

export function runToEnd(s: SimState): SimState {
  while (!isFinished(s)) step(s, DT);
  return s;
}

function totalChildren(list: Twin[]): number {
  let n = 0;
  for (const tw of list) n += tw.children;
  return n;
}

// ---- 集計 ----

/** 子ども 1 人ずつの区別 (描画と集計に使う) */
export type ChildKind = "normal" | "paidAnyway" | "extra";

/**
 * 方針の世界の i 番目の女性の j 番目の子は何か。
 * - extra: 影の世界ではまだ (または最後まで) 生まれていない子 = 方針で増えた子
 * - paidAnyway: 影でも生まれている子に、お金を払った
 * - normal: お金の出ない子
 */
export function childKind(s: SimState, i: number, j: number): ChildKind {
  const pol = s.pol[i];
  if (j >= s.base[i].children) return "extra";
  return pol.births[j].paid > 0 ? "paidAnyway" : "normal";
}

export interface SimStats {
  t: number;
  /** 女性の年齢 */
  age: number;
  women: number;
  births: number;
  baseBirths: number;
  /** 1 人の女性あたりの子どもの数 */
  perWoman: number;
  basePerWoman: number;
  /** 方針で増えた子ども (影との差) */
  extra: number;
  /** お金を受け取った出生 */
  paidBirths: number;
  /** そのうち、影でも生まれていた子 */
  paidAnyway: number;
  /** 国が払ったお金 (万円) */
  cost: number;
  /** 増えた子ども 1 人あたりの費用 (万円) */
  costPerExtra: number;
  /** 第 3 子以降の出生 (方針 / 影) */
  third: number;
  baseThird: number;
  /** 第 3 子を産んだ平均年齢 (方針 / 影) */
  thirdAge: number;
  baseThirdAge: number;
  /** 結婚していない女性の割合 */
  unmarried: number;
  /** お金を 1 円も受け取っていない女性の割合 */
  noPay: number;
  /** 「同じ予算を全員に」の 1 人あたりの額 (万円) */
  allAmount: number;
}

export function getStats(s: SimState): SimStats {
  const n = s.women.length;
  const age = START_AGE + s.t;
  let births = 0;
  let baseBirths = 0;
  let paidBirths = 0;
  let paidAnyway = 0;
  let third = 0;
  let baseThird = 0;
  let thirdAgeSum = 0;
  let baseThirdAgeSum = 0;
  let unmarried = 0;
  let noPay = 0;
  for (let i = 0; i < n; i++) {
    const pol = s.pol[i];
    const base = s.base[i];
    births += pol.children;
    baseBirths += base.children;
    if (s.women[i].marryAge > age) unmarried++;
    let got = false;
    for (let j = 0; j < pol.births.length; j++) {
      const b = pol.births[j];
      if (b.paid > 0) {
        paidBirths++;
        got = true;
        if (j < base.children) paidAnyway++;
      }
      if (j >= 2) third++;
      if (j === 2) thirdAgeSum += b.age;
    }
    for (let j = 2; j < base.births.length; j++) {
      baseThird++;
      if (j === 2) baseThirdAgeSum += base.births[j].age;
    }
    if (!got) noPay++;
  }
  const thirdMothers = s.pol.filter((tw) => tw.children >= 3).length;
  const baseThirdMothers = s.base.filter((tw) => tw.children >= 3).length;
  const extra = births - baseBirths;
  return {
    t: s.t,
    age,
    women: n,
    births,
    baseBirths,
    perWoman: births / n,
    basePerWoman: baseBirths / n,
    extra,
    paidBirths,
    paidAnyway,
    cost: s.cost,
    costPerExtra: extra > 0 ? s.cost / extra : Infinity,
    third,
    baseThird,
    thirdAge: thirdMothers > 0 ? thirdAgeSum / thirdMothers : NaN,
    baseThirdAge: baseThirdMothers > 0 ? baseThirdAgeSum / baseThirdMothers : NaN,
    unmarried: unmarried / n,
    noPay: noPay / n,
    allAmount: s.allAmount,
  };
}

export interface AggregateStats {
  runs: number;
  /** 女性 100 人あたりに直した平均 */
  births: number;
  baseBirths: number;
  extra: number;
  paidBirths: number;
  paidAnyway: number;
  /** 費用 (女性 100 人あたり、万円) */
  cost: number;
  /** 増えた子ども 1 人あたりの費用 = 費用の合計 ÷ 増えた子の合計 (万円) */
  costPerExtra: number;
  perWoman: number;
  basePerWoman: number;
  thirdAge: number;
  baseThirdAge: number;
  noPay: number;
}

/** 乱数の種を変えた 400 人で最後まで回し、女性 100 人あたりに直して平均する */
export function aggregate(params: SimParams, policy: Policy, runs: number): AggregateStats {
  let births = 0;
  let baseBirths = 0;
  let extra = 0;
  let paidBirths = 0;
  let paidAnyway = 0;
  let cost = 0;
  let women = 0;
  let thirdAge = 0;
  let thirdN = 0;
  let baseThirdAge = 0;
  let baseThirdN = 0;
  let noPay = 0;
  for (let r = 0; r < runs; r++) {
    const s = runToEnd(createSim({ ...params, seed: params.seed + r * 7919 }, policy));
    const st = getStats(s);
    births += st.births;
    baseBirths += st.baseBirths;
    extra += st.extra;
    paidBirths += st.paidBirths;
    paidAnyway += st.paidAnyway;
    cost += st.cost;
    women += st.women;
    noPay += st.noPay;
    if (Number.isFinite(st.thirdAge)) {
      thirdAge += st.thirdAge;
      thirdN++;
    }
    if (Number.isFinite(st.baseThirdAge)) {
      baseThirdAge += st.baseThirdAge;
      baseThirdN++;
    }
  }
  const per100 = 100 / women;
  return {
    runs,
    births: births * per100,
    baseBirths: baseBirths * per100,
    extra: extra * per100,
    paidBirths: paidBirths * per100,
    paidAnyway: paidAnyway * per100,
    cost: cost * per100,
    costPerExtra: extra > 0 ? cost / extra : Infinity,
    perWoman: births / women,
    basePerWoman: baseBirths / women,
    thirdAge: thirdN > 0 ? thirdAge / thirdN : NaN,
    baseThirdAge: baseThirdN > 0 ? baseThirdAge / baseThirdN : NaN,
    noPay: noPay / runs,
  };
}
