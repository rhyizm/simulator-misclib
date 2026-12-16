/**
 * 変動金利の住宅ローンを組んだ 240 世帯の町を、1 か月ずつ動かすモデル。
 *
 * - 日銀の政策金利 (半年ごとの道筋 + 試行ごとのぶれ) が、4 月と 10 月の見直しで銀行の基準金利に移る
 * - 各世帯の適用金利 = 基準金利 + 世帯ごとの上乗せ (最低 0.29%)
 * - 返済のルールだけが世界ごとに違う
 *   - rule:  5 年ルール + 125% ルール (返済額は 5 年ごとにしか変わらず、上がっても前の 1.25 倍まで)
 *   - semi:  半年ごとに見直し (金利が変わるたびに、残りの期間で返し終わる額に計算し直す)
 *   - fixed: 2027 年 1 月に固定金利へ借り換え (それまでは rule と同じ)
 * - 返済額が利息に届かない月は、足りない分が「未払利息」としてたまり、元本は減らない
 * - 最終回に残った元本と未払利息は一括で払う (最終回の一括返済)
 *
 * React や DOM に依存しない純粋な TypeScript。node --test で検証できる。
 */

/** 2000 年 1 月を 0 とした月の番号 */
export function ym(year: number, month: number): number {
  return (year - 2000) * 12 + (month - 1);
}
export function yearOf(m: number): number {
  return 2000 + Math.floor(m / 12);
}
export function monthOf(m: number): number {
  return (m % 12) + 1;
}
export function fmtYm(m: number): string {
  return `${yearOf(m)}年${monthOf(m)}月`;
}

/** いちばん古い借り入れ */
export const FIRST_LOAN_YEAR = 2011;
export const LAST_LOAN_YEAR = 2026;
export const SIM_FROM = ym(FIRST_LOAN_YEAR, 1);
/** 画面に映す期間 */
export const WINDOW_START = ym(2025, 1);
export const WINDOW_END = ym(2036, 12);
/** シナリオの金利の道筋が始まる月 (それより前は実際の利上げを近似) */
export const FUTURE_FROM = ym(2027, 1);
export const WINDOW_MONTHS = WINDOW_END - WINDOW_START + 1;

export const COHORTS = LAST_LOAN_YEAR - FIRST_LOAN_YEAR + 1; // 16 行
export const PER_COHORT = 15; // 15 列
export const HOUSEHOLDS = COHORTS * PER_COHORT; // 240 世帯

export const TERM_MONTHS = 35 * 12;
export const RATE_FLOOR = 0.29;
/** 返済負担率の目安 (年間返済 / 税込年収)。審査で使われる上限の目安が 35% */
export const BURDEN_HIGH = 0.35;
export const BURDEN_MID = 0.25;
/** 返済額が一度にこれ以上増えたら「跳ね上がり」と数える */
export const JUMP_RATIO = 1.2;

/** 2026 年 12 月までの政策金利 (実際の利上げを月単位で近似した値) */
const HISTORY: [number, number][] = [
  [ym(2011, 1), -0.1],
  [ym(2024, 3), 0.05],
  [ym(2024, 8), 0.25],
  [ym(2025, 2), 0.5],
  [ym(2026, 1), 0.75],
  [ym(2026, 4), 1.0],
  [ym(2026, 7), 1.25],
  [ym(2026, 12), 1.5],
];

export type PolicyId = "rule" | "semi" | "fixed";

export interface Policy {
  id: PolicyId;
  name: string;
}

export const POLICIES: Record<PolicyId, Policy> = {
  rule: { id: "rule", name: "5 年ルール + 125% ルール" },
  semi: { id: "semi", name: "半年ごとに見直し" },
  fixed: { id: "fixed", name: "2027 年 1 月に固定へ借り換え" },
};

export interface SimParams {
  seed: number;
  /** 2027 年 1 月から半年ごとの政策金利 (%)。足りない分は最後の値が続く */
  path: number[];
  /** 半年ごとに、道筋から 0.25% ずれる確率 */
  pathNoise: number;
  /** 2027 年以降の賃金の伸び (年率、0.02 = 2%) */
  wageGrowth: number;
  /** 借り入れの年収倍率の中心 (2024 年以降の借り入れ。古いほど少し小さい) */
  loanMultiple: number;
  /** 借り換え先の固定金利 (%) */
  fixedRate: number;
  /** 借り換えの諸費用 (残高に対する割合) */
  refiCost: number;
}

export interface Household {
  id: number;
  row: number;
  col: number;
  startM: number;
  principal: number; // 万円
  spread: number; // %
  /** 年ごとの税込年収 (万円)。index = 年 - FIRST_LOAN_YEAR */
  income: number[];
  example: boolean;

  started: boolean;
  balance: number;
  unpaid: number;
  pay: number; // 毎月の返済額 (万円)
  rate: number; // いまの適用金利 (%)
  refinanced: boolean;
  /** 借りてから払った利息 (発生ベース) と借り換え費用の合計 */
  costAll: number;
  /** 画面の期間に入ってからの値 */
  everOver35: boolean;
  everUnpaid: boolean;
  jumped: boolean;
  maxJump: number;
  lastJumpM: number;
  payAtWindowStart: number;
}

export interface SeriesPoint {
  m: number;
  over35: number; // %
  avgPay: number; // 万円
  unpaid: number; // 世帯
  example: number; // 万円
  rate: number; // 適用金利の平均 %
  policy: number; // 政策金利 %
}

export interface SimState {
  params: SimParams;
  policy: Policy;
  m: number;
  /** 月ごとの政策金利。index = m - SIM_FROM */
  policyRate: number[];
  /** 月ごとの銀行の基準金利 (4 月・10 月の見直し時点の政策金利) */
  bankBase: number[];
  households: Household[];
  series: SeriesPoint[];
}

// ---- 乱数 ----

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normal(rnd: () => number): number {
  const u = Math.max(1e-12, rnd());
  const v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

// ---- ローンの計算 ----

/** 元利均等の毎月の返済額 */
export function annuity(balance: number, ratePct: number, months: number): number {
  if (months <= 0) return balance;
  const i = ratePct / 100 / 12;
  if (i <= 0) return balance / months;
  return (balance * i) / (1 - Math.pow(1 + i, -months));
}

function wageHistory(year: number): number {
  if (year <= 2024) return 0.005;
  return 0.025;
}

function buildRates(params: SimParams, rnd: () => number) {
  const n = WINDOW_END - SIM_FROM + 1;
  const policyRate = new Array<number>(n);
  let h = 0;
  let offset = 0;
  let pathIdx = -1;
  let current = HISTORY[0][1];
  for (let k = 0; k < n; k++) {
    const m = SIM_FROM + k;
    if (m < FUTURE_FROM) {
      while (h + 1 < HISTORY.length && HISTORY[h + 1][0] <= m) h++;
      current = HISTORY[h][1];
    } else if ((m - FUTURE_FROM) % 6 === 0) {
      pathIdx++;
      const base = params.path[Math.min(pathIdx, params.path.length - 1)] ?? 1.5;
      if (pathIdx > 0 && rnd() < params.pathNoise) offset += rnd() < 0.5 ? -0.25 : 0.25;
      offset = Math.max(-0.75, Math.min(0.75, offset));
      current = Math.max(0, base + offset);
    }
    policyRate[k] = current;
  }
  // 銀行の基準金利は 4 月と 10 月にだけ動く
  const bankBase = new Array<number>(n);
  let base = policyRate[0];
  for (let k = 0; k < n; k++) {
    const mo = monthOf(SIM_FROM + k);
    if (mo === 4 || mo === 10) base = policyRate[k];
    bankBase[k] = base;
  }
  return { policyRate, bankBase };
}

function appliedRate(s: SimState, h: Household, m: number): number {
  const k = Math.min(s.bankBase.length - 1, m - SIM_FROM);
  return Math.max(RATE_FLOOR, s.bankBase[k] + h.spread);
}

export function incomeAt(h: Household, m: number): number {
  const idx = Math.min(h.income.length - 1, Math.max(0, yearOf(m) - FIRST_LOAN_YEAR));
  return h.income[idx];
}

export function burdenOf(h: Household, m: number): number {
  return (h.pay * 12) / incomeAt(h, m);
}

export function createSim(params: SimParams, policy: Policy): SimState {
  const rnd = mulberry32(params.seed);
  const { policyRate, bankBase } = buildRates(params, rnd);
  const lastYear = yearOf(WINDOW_END);
  const households: Household[] = [];
  for (let row = 0; row < COHORTS; row++) {
    const year = FIRST_LOAN_YEAR + row;
    for (let col = 0; col < PER_COHORT; col++) {
      const id = households.length;
      const example = year === 2021 && col === 7;
      const month = example ? 4 : 1 + Math.floor(rnd() * 12);
      const incomeStart = example ? 600 : 620 * Math.exp(0.28 * normal(rnd));
      const older = Math.max(0, 2024 - year);
      const mult = example
        ? 4000 / 600
        : Math.max(3.5, Math.min(10, params.loanMultiple - 0.12 * older + 0.9 * normal(rnd)));
      const spread = example ? 0.45 : 0.35 + rnd() * 0.35;
      const income: number[] = [];
      let inc = incomeStart;
      for (let y = FIRST_LOAN_YEAR; y <= lastYear; y++) {
        // 年ごとの伸びとぶれ、まれな減収 (転職・病気など)
        const g = y >= 2027 ? params.wageGrowth : wageHistory(y);
        const noise = 0.015 * normal(rnd);
        const shock = rnd() < 0.015;
        if (y > year) {
          inc *= 1 + (example ? g : g + noise);
          if (shock && !example) inc *= 0.7;
        }
        income.push(y < year ? incomeStart : inc);
      }
      households.push({
        id,
        row,
        col,
        startM: ym(year, month),
        principal: Math.round(incomeStart * mult),
        spread,
        income,
        example,
        started: false,
        balance: 0,
        unpaid: 0,
        pay: 0,
        rate: 0,
        refinanced: false,
        costAll: 0,
        everOver35: false,
        everUnpaid: false,
        jumped: false,
        maxJump: 1,
        lastJumpM: -999,
        payAtWindowStart: 0,
      });
    }
  }
  const s: SimState = { params, policy, m: SIM_FROM, policyRate, bankBase, households, series: [] };
  // 画面の期間が始まるまで早送りする
  while (s.m < WINDOW_START) stepMonth(s);
  for (const h of s.households) h.payAtWindowStart = h.pay;
  s.series.push(snapshot(s));
  return s;
}

/** 1 世帯を 1 か月進める。inWindow のときだけ「画面の期間」の記録をつける */
function advance(
  h: Household,
  m: number,
  newRateRaw: number,
  policy: PolicyId,
  params: SimParams,
  inWindow: boolean,
): void {
  if (m < h.startM) return;
  const k = m - h.startM;
  if (k >= TERM_MONTHS) return;
  if (!h.started) {
    h.started = true;
    h.balance = h.principal;
    h.rate = newRateRaw;
    h.pay = annuity(h.balance, h.rate, TERM_MONTHS);
  }
  const prevPay = h.pay;
  const remaining = TERM_MONTHS - k;

  if (policy === "fixed" && !h.refinanced && m >= FUTURE_FROM) {
    const cost = h.balance * params.refiCost;
    h.balance += h.unpaid + cost;
    h.costAll += cost;
    h.unpaid = 0;
    h.refinanced = true;
    h.rate = params.fixedRate;
    h.pay = annuity(h.balance, h.rate, remaining);
  } else if (!h.refinanced) {
    const newRate = newRateRaw;
    if (policy === "semi") {
      if (Math.abs(newRate - h.rate) > 1e-9) h.pay = annuity(h.balance, newRate, remaining);
    } else if (k > 0 && k % 60 === 0) {
      // 5 年ごとの見直し。上がるときは前の 1.25 倍まで
      h.pay = Math.min(annuity(h.balance, newRate, remaining), prevPay * 1.25);
    }
    h.rate = newRate;
  }

  if (inWindow && prevPay > 0 && h.pay > prevPay * 1.0001) {
    const r = h.pay / prevPay;
    h.lastJumpM = m;
    if (r > h.maxJump) h.maxJump = r;
    if (r >= JUMP_RATIO) h.jumped = true;
  }

  const interest = (h.balance * h.rate) / 100 / 12;
  h.costAll += interest;
  if (k === TERM_MONTHS - 1) {
    // 最終回: 残りを全部払う
    h.balance = 0;
    h.unpaid = 0;
    return;
  }
  const avail = h.pay - interest;
  if (avail >= 0) {
    const toUnpaid = Math.min(h.unpaid, avail);
    h.unpaid -= toUnpaid;
    h.balance -= avail - toUnpaid;
    if (h.balance < 1e-6) h.balance = 0;
  } else {
    h.unpaid += -avail;
  }
  if (inWindow) {
    if (h.unpaid > 0.01) h.everUnpaid = true;
    if (burdenOf(h, m) > BURDEN_HIGH) h.everOver35 = true;
  }
}

function stepMonth(s: SimState): void {
  const inWindow = s.m >= WINDOW_START;
  for (const h of s.households) advance(h, s.m, appliedRate(s, h, s.m), s.policy.id, s.params, inWindow);
  s.m++;
}

export function isFinished(s: SimState): boolean {
  return s.m > WINDOW_END;
}

/** 1 か月進める */
export function step(s: SimState): void {
  if (isFinished(s)) return;
  stepMonth(s);
  s.series.push(snapshot(s));
}

export function runToEnd(s: SimState): SimState {
  while (!isFinished(s)) step(s);
  return s;
}

/** いま表示している月 (直前に処理した月) */
export function shownMonth(s: SimState): number {
  return s.m - 1;
}

export function policyRateAt(s: SimState, m: number): number {
  return s.policyRate[Math.min(s.policyRate.length - 1, Math.max(0, m - SIM_FROM))];
}

function activeAt(h: Household, m: number): boolean {
  return h.started && m >= h.startM && m - h.startM < TERM_MONTHS;
}

function snapshot(s: SimState): SeriesPoint {
  const m = shownMonth(s);
  let n = 0;
  let over = 0;
  let pay = 0;
  let unpaid = 0;
  let rate = 0;
  let example = 0;
  for (const h of s.households) {
    if (!activeAt(h, m)) continue;
    n++;
    pay += h.pay;
    rate += h.rate;
    if (burdenOf(h, m) > BURDEN_HIGH) over++;
    if (h.unpaid > 0.01) unpaid++;
    if (h.example) example = h.pay;
  }
  return {
    m,
    over35: n ? Math.round((over / n) * 1000) / 10 : 0,
    avgPay: n ? Math.round((pay / n) * 100) / 100 : 0,
    unpaid,
    example: Math.round(example * 100) / 100,
    rate: n ? Math.round((rate / n) * 100) / 100 : 0,
    policy: policyRateAt(s, m),
  };
}

export interface Projection {
  /** 最終回に一括で払う額 (万円) */
  balloon: number;
  /** 借りてから完済までに払う利息と借り換え費用 (万円) */
  cost: number;
}

/** いまの金利がこのまま続いたら、完済までどうなるか */
export function project(s: SimState, h: Household): Projection {
  const c: Household = { ...h };
  const rate = c.rate;
  let m = s.m;
  let balloon = 0;
  while (c.started && m - c.startM < TERM_MONTHS) {
    const k = m - c.startM;
    if (k === TERM_MONTHS - 1) {
      const interest = (c.balance * c.rate) / 100 / 12;
      c.costAll += interest;
      balloon = Math.max(0, c.balance + interest + c.unpaid - c.pay);
      break;
    }
    advance(c, m, rate, s.policy.id === "fixed" ? "fixed" : s.policy.id, s.params, false);
    m++;
  }
  return { balloon, cost: c.costAll };
}

export interface SimStats {
  m: number;
  borrowers: number;
  avgPay: number;
  avgBurden: number;
  over35Share: number;
  unpaidCount: number;
  unpaidTotal: number; // 万円
  everOver35Share: number;
  jumpedShare: number;
  everUnpaidShare: number;
  balanceAvg: number; // 万円
  policyRate: number;
  avgRate: number;
  /** いまの金利が続いたら、最終回に一括返済が残る世帯 */
  balloonShare: number;
  balloonAvg: number; // 一括が残る世帯の平均 (万円)
  costAvg: number; // 完済までの利息 + 費用の平均 (万円)
  example: { pay: number; burden: number; unpaid: number; balance: number; rate: number; startPay: number };
}

export function getStats(s: SimState): SimStats {
  const m = shownMonth(s);
  let n = 0;
  let pay = 0;
  let burden = 0;
  let over = 0;
  let unpaidCount = 0;
  let unpaidTotal = 0;
  let everOver = 0;
  let jumped = 0;
  let everUnpaid = 0;
  let balance = 0;
  let rate = 0;
  let balloonN = 0;
  let balloonSum = 0;
  let cost = 0;
  let ex = { pay: 0, burden: 0, unpaid: 0, balance: 0, rate: 0, startPay: 0 };
  for (const h of s.households) {
    if (!activeAt(h, m)) continue;
    n++;
    const b = burdenOf(h, m);
    pay += h.pay;
    burden += b;
    rate += h.rate;
    balance += h.balance;
    if (b > BURDEN_HIGH) over++;
    if (h.unpaid > 0.01) {
      unpaidCount++;
      unpaidTotal += h.unpaid;
    }
    if (h.everOver35) everOver++;
    if (h.jumped) jumped++;
    if (h.everUnpaid) everUnpaid++;
    const pr = project(s, h);
    if (pr.balloon > 0.5) {
      balloonN++;
      balloonSum += pr.balloon;
    }
    cost += pr.cost;
    if (h.example)
      ex = { pay: h.pay, burden: b, unpaid: h.unpaid, balance: h.balance, rate: h.rate, startPay: annuity(h.principal, appliedRate(s, h, h.startM), TERM_MONTHS) };
  }
  const d = Math.max(1, n);
  return {
    m,
    borrowers: n,
    avgPay: pay / d,
    avgBurden: burden / d,
    over35Share: over / d,
    unpaidCount,
    unpaidTotal,
    everOver35Share: everOver / d,
    jumpedShare: jumped / d,
    everUnpaidShare: everUnpaid / d,
    balanceAvg: balance / d,
    policyRate: policyRateAt(s, m),
    avgRate: rate / d,
    balloonShare: balloonN / d,
    balloonAvg: balloonN ? balloonSum / balloonN : 0,
    costAvg: cost / d,
    example: ex,
  };
}

export interface AggregateStats {
  runs: number;
  everOver35Share: number;
  over35ShareEnd: number;
  jumpedShare: number;
  everUnpaidShare: number;
  unpaidTotalOku: number; // 億円 (2036 年末、町全体)
  balanceAvg: number;
  balloonShare: number;
  balloonAvg: number;
  costAvg: number;
  avgPayEnd: number;
  maxOver35: number; // 期間中でいちばん高かった 35% 超の割合 (%)
}

export function aggregate(params: SimParams, policy: Policy, runs: number): AggregateStats {
  const acc: AggregateStats = {
    runs,
    everOver35Share: 0,
    over35ShareEnd: 0,
    jumpedShare: 0,
    everUnpaidShare: 0,
    unpaidTotalOku: 0,
    balanceAvg: 0,
    balloonShare: 0,
    balloonAvg: 0,
    costAvg: 0,
    avgPayEnd: 0,
    maxOver35: 0,
  };
  let balloonRuns = 0;
  for (let r = 0; r < runs; r++) {
    const s = runToEnd(createSim({ ...params, seed: params.seed + r * 7919 }, policy));
    const st = getStats(s);
    acc.everOver35Share += st.everOver35Share;
    acc.over35ShareEnd += st.over35Share;
    acc.jumpedShare += st.jumpedShare;
    acc.everUnpaidShare += st.everUnpaidShare;
    acc.unpaidTotalOku += st.unpaidTotal / 10000;
    acc.balanceAvg += st.balanceAvg;
    acc.balloonShare += st.balloonShare;
    if (st.balloonShare > 0) {
      acc.balloonAvg += st.balloonAvg;
      balloonRuns++;
    }
    acc.costAvg += st.costAvg;
    acc.avgPayEnd += st.avgPay;
    acc.maxOver35 += Math.max(...s.series.map((p) => p.over35));
  }
  for (const key of Object.keys(acc) as (keyof AggregateStats)[]) {
    if (key === "runs" || key === "balloonAvg") continue;
    acc[key] /= runs;
  }
  acc.balloonAvg = balloonRuns ? acc.balloonAvg / balloonRuns : 0;
  return acc;
}
