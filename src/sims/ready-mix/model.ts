/**
 * 生コン工場の「抜き取り強度試験」と、配合の不正の見つかり方のモデル。
 *
 * - 1 ステップ = 1 稼働日 (1 年 = 250 日)。工場は同時に 6 つの現場へ出荷し、
 *   各現場はその日に打設するかどうかを決め、打設するなら 15〜120 m³ を 4.5 m³ のミキサー車で運ぶ。
 * - トラック 1 台ごとの 28 日強度 = 配合強度 + その日のばらつき + 車ごとのばらつき (+ 不正の影響)。
 * - 受入検査 (JIS A 5308 の考え方): 150 m³ ごと (かつ打設日ごとに最低 1 回) に 1 台を選び、
 *   供試体 3 本の平均を 1 回の試験結果とする。
 *   1 回の結果が呼び強度の 85% 未満、または同じ現場の 3 回ごとの平均が呼び強度未満なら不合格。
 * - 不正: ある日に (サイロを空けるため) 計画外のセメントを混ぜる。その日の車の一部が不正な配合になる。
 *   強度への影響 (shift) はシナリオとスライダーで決める。0 なら強度は変わらない。
 * - 見つかるきっかけ: 不合格の調査 / 抜き打ち監査 / 計量記録の自動送信 / 内部通報。
 *   見つかった日から不正は止まる。
 */

export type Channel = "test" | "audit" | "auto" | "whistle";

export const CHANNEL_LABEL: Record<Channel, string> = {
  test: "強度試験の不合格",
  audit: "抜き打ち監査",
  auto: "計量記録の自動チェック",
  whistle: "内部通報",
};

export type PolicyId = "test" | "test50" | "audit" | "auto" | "all";

export interface Policy {
  id: PolicyId;
  short: string;
  label: string;
  description: string;
  /** 何 m³ に 1 回試験するか */
  lot: number;
  audit: boolean;
  auto: boolean;
}

export const POLICIES: Policy[] = [
  {
    id: "test",
    short: "強度試験だけ",
    label: "強度試験だけ (150 m³ に 1 回)",
    description: "いまの受入検査。150 m³ ごと、かつ打設日ごとに 1 回、供試体 3 本の 28 日強度を確かめる。",
    lot: 150,
    audit: false,
    auto: false,
  },
  {
    id: "test50",
    short: "試験を 3 倍",
    label: "強度試験を 3 倍 (50 m³ に 1 回)",
    description: "試験の回数を 3 倍にする。不正の種類は確かめず、強度だけを見るのは同じ。",
    lot: 50,
    audit: false,
    auto: false,
  },
  {
    id: "audit",
    short: "+ 抜き打ち監査",
    label: "強度試験 + 月 1 回の抜き打ち監査",
    description: "強度試験に加えて、月に 1 回、工場の記録とセメントの入荷・在庫を突き合わせる。記録が改ざんされていると見落とす。",
    lot: 150,
    audit: true,
    auto: false,
  },
  {
    id: "auto",
    short: "+ 計量記録の自動送信",
    label: "強度試験 + 計量記録の自動送信",
    description: "練り混ぜのたびに、どのサイロのセメントを何 kg 量ったかを外部へ自動で送り、配合計画と照合する。あとから書き換えられない。",
    lot: 150,
    audit: false,
    auto: true,
  },
  {
    id: "all",
    short: "全部",
    label: "試験 3 倍 + 監査 + 自動送信",
    description: "試験を 3 倍にし、監査と計量記録の自動送信も入れる。",
    lot: 50,
    audit: true,
    auto: true,
  },
];

export function getPolicy(id: PolicyId): Policy {
  return POLICIES.find((p) => p.id === id) ?? POLICIES[0];
}

export interface SimParams {
  /** 何年分動かすか (1 年 = 250 稼働日) */
  years: number;
  /** 呼び強度 (N/mm²) */
  nominal: number;
  /** 配合強度の割増し (配合強度 − 呼び強度, N/mm²) */
  margin: number;
  /** 日ごとのばらつき (標準偏差, N/mm²) */
  sdDay: number;
  /** 車ごとのばらつき */
  sdTruck: number;
  /** 供試体 1 本ごとの試験のばらつき */
  sdCylinder: number;
  /** 不正の日に、不正な車の強度がどれだけ変わるか (平均, N/mm²) */
  fraudShift: number;
  /** 不正な車ごとの強度の追加のばらつき (混ぜる量が日によって違う) */
  fraudSd: number;
  /** 不正をする日の割合 */
  fraudDayRate: number;
  /** 不正の日に、不正な配合になる車の割合 */
  fraudTruckShare: number;
  /** 不合格の調査で、その現場の不正が見つかる確率 */
  investigateCatch: number;
  /** 監査 1 回で、前回から不正があったときに見つかる確率 */
  auditCatch: number;
  /** 計量記録の自動チェックで、不正の日が見つかる確率 */
  autoCatch: number;
  /** 不正の日 1 日あたり、内部通報される確率 */
  whistle: number;
  seed: number;
}

export const DAYS_PER_YEAR = 250;
export const START_YEAR = 2021;
export const TRUCK_M3 = 4.5;
export const N_SLOTS = 6;
const POUR_PROB = 0.5;
const POUR_MIN = 15;
const POUR_MAX = 120;
const SITE_MIN = 60;
const SITE_MAX = 1500;
const AUDIT_EVERY = 21;

/** 強度のヒストグラムの範囲 (N/mm²) */
export const HIST_MIN = 12;
export const HIST_MAX = 40;
export const HIST_BIN = 0.5;
export const HIST_N = Math.round((HIST_MAX - HIST_MIN) / HIST_BIN);

export interface TestRecord {
  day: number;
  value: number;
  /** 選ばれた車が不正な配合だったか */
  fraud: boolean;
  fail: boolean;
}

export interface Site {
  /** 通し番号 (1 から) */
  no: number;
  total: number;
  poured: number;
  fraudM3: number;
  tests: number[];
  /** 試験ごとに、その日の打設に不正な車が混じっていたか */
  testPourFraud: boolean[];
  /** 直近の試験 (描画用、合否) */
  recent: boolean[];
  fails: number;
  /** 最後に打設した日 */
  lastPour: number;
}

export interface SeriesPoint {
  day: number;
  /** 発覚までに出荷された不正な生コンの累計 (m³) */
  fraudM3: number;
  /** 不正な生コンを受け取った現場の数 */
  fraudSites: number;
  /** 試験の累計回数 */
  tests: number;
}

export interface SimState {
  params: SimParams;
  policy: PolicyId;
  day: number;
  days: number;
  slots: Site[];
  siteCount: number;
  fraudActive: boolean;
  detectedDay: number | null;
  detectedBy: Channel | null;
  fraudDaysSinceAudit: number;
  shippedM3: number;
  fraudM3: number;
  fraudDays: number;
  fraudSites: number;
  belowNominalM3: number;
  belowNominalFraudM3: number;
  tests: number;
  fails: number;
  /** 不正と関係のない不合格 (ふつうのばらつきで落ちた) */
  falseFails: number;
  /** 不正な車を選んだ試験の回数 */
  fraudSampled: number;
  /** 打設したトラックの強度の分布 (ふつう / 不正) */
  histNormal: number[];
  histFraud: number[];
  log: TestRecord[];
  series: SeriesPoint[];
  rngProd: () => number;
  rngTest: () => number;
  rngDetect: () => number;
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

function gauss(rng: () => number): number {
  const u = Math.max(1e-12, rng());
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** 1 ステップ = 1 稼働日 */
export const DT = 1;

export function mixStrength(p: SimParams): number {
  return p.nominal + p.margin;
}

/** 試験 1 回 (3 本の平均) のふつうのばらつき */
export function testSd(p: SimParams): number {
  return Math.sqrt(p.sdDay ** 2 + p.sdTruck ** 2 + p.sdCylinder ** 2 / 3);
}

export function dateLabel(day: number): string {
  const y = START_YEAR + Math.floor(day / DAYS_PER_YEAR);
  const m = Math.floor(((day % DAYS_PER_YEAR) / DAYS_PER_YEAR) * 12) + 1;
  return `${y} 年 ${m} 月`;
}

export function yearLabel(day: number): string {
  return `${START_YEAR + Math.floor(day / DAYS_PER_YEAR)}`;
}

function newSite(s: SimState): Site {
  s.siteCount++;
  const r = s.rngProd();
  // 小さな現場が多く、大きな現場は少ない
  const total = Math.round(SITE_MIN + (SITE_MAX - SITE_MIN) * r * r);
  return { no: s.siteCount, total, poured: 0, fraudM3: 0, tests: [], testPourFraud: [], recent: [], fails: 0, lastPour: -1 };
}

export function createSim(params: SimParams, policy: PolicyId): SimState {
  const s: SimState = {
    params,
    policy,
    day: 0,
    days: Math.round(params.years * DAYS_PER_YEAR),
    slots: [],
    siteCount: 0,
    fraudActive: true,
    detectedDay: null,
    detectedBy: null,
    fraudDaysSinceAudit: 0,
    shippedM3: 0,
    fraudM3: 0,
    fraudDays: 0,
    fraudSites: 0,
    belowNominalM3: 0,
    belowNominalFraudM3: 0,
    tests: 0,
    fails: 0,
    falseFails: 0,
    fraudSampled: 0,
    histNormal: new Array(HIST_N).fill(0),
    histFraud: new Array(HIST_N).fill(0),
    log: [],
    series: [{ day: -1, fraudM3: 0, fraudSites: 0, tests: 0 }],
    rngProd: mulberry32(params.seed),
    rngTest: mulberry32(params.seed ^ 0x5bd1e995),
    rngDetect: mulberry32(params.seed ^ 0x27d4eb2d),
  };
  for (let i = 0; i < N_SLOTS; i++) s.slots.push(newSite(s));
  return s;
}

function detect(s: SimState, by: Channel) {
  if (!s.fraudActive) return;
  s.fraudActive = false;
  s.detectedDay = s.day;
  s.detectedBy = by;
}

function histIndex(v: number): number {
  return Math.max(0, Math.min(HIST_N - 1, Math.floor((v - HIST_MIN) / HIST_BIN)));
}

export function step(s: SimState) {
  if (s.day >= s.days) return;
  const p = s.params;
  const pol = getPolicy(s.policy);
  const rp = s.rngProd;
  const rt = s.rngTest;
  const rd = s.rngDetect;
  const m = mixStrength(p);

  // 乱数は不正の有無にかかわらず同じ順で引く (左右の世界で同じ生産になるように)
  const fraudRoll = rp();
  const fraudToday = s.fraudActive && fraudRoll < p.fraudDayRate;
  if (fraudToday) {
    s.fraudDays++;
    s.fraudDaysSinceAudit++;
  }
  const dayOff = gauss(rp) * p.sdDay;

  for (let k = 0; k < N_SLOTS; k++) {
    const site = s.slots[k];
    const pourRoll = rp();
    const volRoll = rp();
    if (pourRoll >= POUR_PROB) continue;
    const want = POUR_MIN + (POUR_MAX - POUR_MIN) * volRoll;
    const vol = Math.min(site.total - site.poured, want);
    const nTrucks = Math.max(1, Math.ceil(vol / TRUCK_M3 - 1e-9));
    const strengths: number[] = [];
    const frauds: boolean[] = [];
    const hadFraudBefore = site.fraudM3 > 0;
    let pourFraud = false;
    for (let t = 0; t < nTrucks; t++) {
      const z = gauss(rp);
      const zf = gauss(rp);
      const fr = rp();
      const isFraud = fraudToday && fr < p.fraudTruckShare;
      const v = m + dayOff + z * p.sdTruck + (isFraud ? p.fraudShift + zf * p.fraudSd : 0);
      const m3 = Math.min(TRUCK_M3, vol - t * TRUCK_M3);
      strengths.push(v);
      frauds.push(isFraud);
      s.shippedM3 += m3;
      if (isFraud) {
        pourFraud = true;
        s.fraudM3 += m3;
        site.fraudM3 += m3;
        s.histFraud[histIndex(v)]++;
      } else {
        s.histNormal[histIndex(v)]++;
      }
      if (v < p.nominal) {
        s.belowNominalM3 += m3;
        if (isFraud) s.belowNominalFraudM3 += m3;
      }
    }
    if (!hadFraudBefore && site.fraudM3 > 0) s.fraudSites++;
    site.poured += vol;
    site.lastPour = s.day;

    // 受入検査: lot m³ ごと、かつ打設日ごとに最低 1 回
    const nTests = Math.max(1, Math.ceil(vol / pol.lot - 1e-9));
    for (let j = 0; j < nTests; j++) {
      const a = Math.floor((j * nTrucks) / nTests);
      const b = Math.max(a + 1, Math.floor(((j + 1) * nTrucks) / nTests));
      const idx = a + Math.floor(rt() * (b - a));
      let cyl = 0;
      for (let c = 0; c < 3; c++) cyl += strengths[idx] + gauss(rt) * p.sdCylinder;
      const value = cyl / 3;
      site.tests.push(value);
      site.testPourFraud.push(pourFraud);
      let fail = value < 0.85 * p.nominal;
      // 調べる対象: 不合格になった試験の打設 (3 回平均なら 3 回分の打設)
      let suspect = fail && pourFraud;
      if (site.tests.length % 3 === 0) {
        const n = site.tests.length;
        const avg = (site.tests[n - 1] + site.tests[n - 2] + site.tests[n - 3]) / 3;
        if (avg < p.nominal) {
          fail = true;
          suspect = suspect || site.testPourFraud[n - 1] || site.testPourFraud[n - 2] || site.testPourFraud[n - 3];
        }
      }
      s.tests++;
      if (frauds[idx]) s.fraudSampled++;
      site.recent.push(!fail);
      if (site.recent.length > 12) site.recent.shift();
      s.log.push({ day: s.day, value, fraud: frauds[idx], fail });
      if (fail) {
        s.fails++;
        site.fails++;
        // 不合格になると、その打設の生コンと工場の記録を調べる。
        // 調べた打設に不正な車が混じっていれば、一定の確率で見つかる
        const roll = rd();
        if (suspect && s.fraudActive) {
          if (roll < p.investigateCatch) detect(s, "test");
        } else if (!suspect) s.falseFails++;
      }
    }
    if (site.poured >= site.total - 1e-9) s.slots[k] = newSite(s);
  }

  // 計量記録の自動チェック (その日のうちに)
  const autoRoll = rd();
  if (pol.auto && fraudToday && autoRoll < p.autoCatch) detect(s, "auto");
  // 内部通報
  const whistleRoll = rd();
  if (fraudToday && whistleRoll < p.whistle) detect(s, "whistle");
  // 抜き打ち監査 (月 1 回)
  if (s.day % AUDIT_EVERY === AUDIT_EVERY - 1) {
    const auditRoll = rd();
    if (pol.audit && s.fraudDaysSinceAudit > 0 && auditRoll < p.auditCatch) detect(s, "audit");
    s.fraudDaysSinceAudit = 0;
  }

  s.series.push({ day: s.day, fraudM3: Math.round(s.fraudM3), fraudSites: s.fraudSites, tests: s.tests });
  s.day++;
}

export function isFinished(s: SimState): boolean {
  return s.day >= s.days;
}

export function runToEnd(s: SimState): SimState {
  while (!isFinished(s)) step(s);
  return s;
}

export interface SimStats {
  day: number;
  shippedM3: number;
  fraudM3: number;
  fraudSites: number;
  fraudDays: number;
  detectedDay: number | null;
  detectedBy: Channel | null;
  tests: number;
  fails: number;
  falseFails: number;
  fraudSampled: number;
  belowNominalM3: number;
  belowNominalFraudM3: number;
  /** 不正な車を選んだ試験のうち、合格した割合 */
  fraudPassRate: number;
}

export function getStats(s: SimState): SimStats {
  let fraudTests = 0;
  let fraudPass = 0;
  for (const r of s.log) {
    if (!r.fraud) continue;
    fraudTests++;
    if (!r.fail) fraudPass++;
  }
  return {
    day: s.day,
    shippedM3: s.shippedM3,
    fraudM3: s.fraudM3,
    fraudSites: s.fraudSites,
    fraudDays: s.fraudDays,
    detectedDay: s.detectedDay,
    detectedBy: s.detectedBy,
    tests: s.tests,
    fails: s.fails,
    falseFails: s.falseFails,
    fraudSampled: s.fraudSampled,
    belowNominalM3: s.belowNominalM3,
    belowNominalFraudM3: s.belowNominalFraudM3,
    fraudPassRate: fraudTests > 0 ? fraudPass / fraudTests : 1,
  };
}

export interface AggregateStats {
  runs: number;
  /** 期間内に見つかった割合 */
  detectedShare: number;
  /** 見つかるまでの年数の平均 (見つからなければ期間の終わりで打ち切り) */
  yearsToDetect: number;
  /** きっかけ別の割合 (見つかった回のうち) */
  byChannel: Record<Channel, number>;
  fraudM3: number;
  fraudSites: number;
  tests: number;
  fails: number;
  falseFails: number;
  belowNominalFraudM3: number;
  fraudPassRate: number;
}

export function aggregate(params: SimParams, policy: PolicyId, runs: number): AggregateStats {
  const acc: AggregateStats = {
    runs,
    detectedShare: 0,
    yearsToDetect: 0,
    byChannel: { test: 0, audit: 0, auto: 0, whistle: 0 },
    fraudM3: 0,
    fraudSites: 0,
    tests: 0,
    fails: 0,
    falseFails: 0,
    belowNominalFraudM3: 0,
    fraudPassRate: 0,
  };
  let detected = 0;
  for (let i = 0; i < runs; i++) {
    const s = runToEnd(createSim({ ...params, seed: params.seed + 7919 * (i + 1) }, policy));
    const st = getStats(s);
    if (st.detectedDay !== null && st.detectedBy) {
      detected++;
      acc.byChannel[st.detectedBy]++;
    }
    acc.yearsToDetect += (st.detectedDay ?? s.days) / DAYS_PER_YEAR;
    acc.fraudM3 += st.fraudM3;
    acc.fraudSites += st.fraudSites;
    acc.tests += st.tests;
    acc.fails += st.fails;
    acc.falseFails += st.falseFails;
    acc.belowNominalFraudM3 += st.belowNominalFraudM3;
    acc.fraudPassRate += st.fraudPassRate;
  }
  acc.detectedShare = detected / runs;
  for (const k of Object.keys(acc.byChannel) as Channel[]) acc.byChannel[k] = detected > 0 ? acc.byChannel[k] / detected : 0;
  acc.yearsToDetect /= runs;
  acc.fraudM3 /= runs;
  acc.fraudSites /= runs;
  acc.tests /= runs;
  acc.fails /= runs;
  acc.falseFails /= runs;
  acc.belowNominalFraudM3 /= runs;
  acc.fraudPassRate /= runs;
  return acc;
}

export interface PowerPoint {
  shift: number;
  /** 1 年以内に強度試験で見つかった割合 */
  detected: number;
}

export interface PowerSeries {
  lot: number;
  points: PowerPoint[];
}

/**
 * 不正による強度の変化 (shift) を変えて、強度試験だけで 1 年以内に見つかる割合を描く。
 * 監査・自動送信・内部通報は入れない。
 */
export function sweepPower(params: SimParams, shifts: number[], lots: number[], runs: number): PowerSeries[] {
  return lots.map((lot) => ({
    lot,
    points: shifts.map((shift) => {
      let hit = 0;
      for (let i = 0; i < runs; i++) {
        const p: SimParams = { ...params, years: 1, fraudShift: shift, whistle: 0, seed: params.seed + 104729 * (i + 1) };
        const s = createSim(p, lot === 150 ? "test" : "test50");
        runToEnd(s);
        if (s.detectedBy === "test") hit++;
      }
      return { shift, detected: hit / runs };
    }),
  }));
}
