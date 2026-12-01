/**
 * 75 歳以上の運転技能検査 (実車試験) のシミュレーション。
 *
 * 一定の違反歴がある 75 歳以上のドライバー (既定 1,000 人) が、免許の更新前に実車試験を受ける。
 * 100 点からの減点で 70 点以上なら合格。落ちても更新の期限までは何度でも受け直せる。
 * そのあと 2 年間、免許を持っている人だけが運転し、人身事故を起こす。
 *
 * - 一人ひとりに「運転の衰え」d (0〜1) があり、試験の各課題で失敗する確率は d とともに上がる。
 *   試験は 1 回 15 分ほどの運転を見るだけなので、同じ人でも受けるたびに点数がぶれる。
 * - 実際の事故の起こしやすさ λ (1 年あたり) は、試験で見える衰えと、試験では見えないもの
 *   (ふだんの走る距離、道、注意の散り方、体調の波) の両方で決まる。
 * - 2 つの世界は「同じ人が、同じ日に、同じ運転をする」。課題ごとの成否も事故の起きる瞬間も
 *   人ごとに先に決めておき、違うのは採点のしかたと受け直しのルールだけにする。
 *
 * React や DOM には依存しない純粋な TypeScript。
 */

/** 1 ステップ = 0.05 か月 */
export const DT = 0.05;
/** 追跡する期間 (か月) */
export const TOTAL_MONTHS = 24;
/** 最初の試験を受ける時期の幅 (か月)。0〜2 か月目に散らばる */
export const FIRST_TEST_SPREAD = 2;
/** 落ちてから受け直すまで (か月) */
export const RETAKE_GAP = 0.5;
/** 最初の試験から更新の期限まで (か月)。この間に受からなければ免許を失う */
export const DEADLINE = 5;
/** 受け直しの最大回数の上限 (計算の都合) */
export const MAX_ATTEMPTS = 11;
/** 違反歴のない 75 歳以上の、2 年間の人身事故 (10 万人あたり)。警察庁の追跡調査の受講者 322〜792 件を丸めた値 */
export const REFERENCE_PER_100K = 500;
/** 違反歴のない 75 歳以上の 1 年あたりの事故率 */
export const REFERENCE_RATE = REFERENCE_PER_100K / 100000 / 2;

// ---- 型 ----

export type AgeBand = 0 | 1 | 2; // 75–79, 80–84, 85+

export interface Driver {
  id: number;
  age: AgeBand;
  /** 運転の衰え (0〜1)。試験の課題の失敗しやすさを決める */
  decline: number;
  /** 1 年あたりの人身事故の起こしやすさ */
  risk: number;
  /** 課題ごとの失敗確率 */
  p: ItemProbs;
  /** 最初の試験の時期 (か月) */
  firstTest: number;
  /** 試験を受けずに免許を返す人 */
  returns: boolean;
  /** 試験ごとの乱数 (課題の成否、その日の調子)。どの世界でも同じものを使う */
  attempts: AttemptDraws[];
  /** 落ちたときに受け直すのをあきらめるかどうかの乱数 (attempts と同じ並び) */
  giveUpDraw: number[];
  /** 2 年間の事故が起きる時刻 (か月) と、サポカーで防げるかの乱数 */
  accidents: { t: number; u: number }[];
}

export interface ItemProbs {
  stop: number;
  turn: number;
  step: number;
  speed: number;
  signal: number;
  misc: number;
  check: number;
  pedal: number;
}

export interface AttemptDraws {
  /** その日の調子 (失敗確率にかかる倍率) */
  day: number;
  stop: number;
  turn: [number, number];
  step: number;
  speed: number;
  signal: number;
  misc: [number, number];
  check: [number, number, number];
  pedal: number;
}

export interface Rules {
  /** 一時不停止 (大) の減点。Infinity なら即不合格 */
  stopBig: number;
  /** 「安全不確認」の減点 (0 なら採点しない) */
  check: number;
  /** 「方向変換」を課題に入れるか */
  pedalTask: boolean;
}

export interface Policy {
  name: string;
  rules: Rules;
  /** 受検できる回数 (Infinity なら期限まで何度でも) */
  maxAttempts: number;
  /** 不合格でも、自動ブレーキなどのついた車に限って運転を続けられる */
  supportCar: boolean;
  /** 1 回の試験にかかる時間 (いまの試験 = 1) */
  duration: number;
}

export interface SimParams {
  drivers: number;
  /** 年齢の構成 (75–79, 80–84, 85+) */
  ageMix: [number, number, number];
  /** 衰えの平均 (年齢ごと) */
  declineMean: [number, number, number];
  /** 1 年あたりの人身事故の平均 (年齢ごと) */
  baseRisk: [number, number, number];
  /** 事故の起こしやすさのうち、試験で見える衰えで説明できる割合 (0〜1) */
  visible: number;
  /** 合格点 */
  passMark: number;
  /** 車がないと暮らせない地域に住む人の割合 */
  rural: number;
  /** サポカーで人身事故が減る割合 */
  supportCarCut: number;
  seed: number;
}

export type Status = "waiting" | "retake" | "passed" | "lost" | "returned" | "limited";

export interface DriverState {
  status: Status;
  /** 受けた回数 */
  tries: number;
  /** 次の試験の時刻 */
  next: number;
  /** 直近の点数 (未受検なら null) */
  score: number | null;
  /** 免許を失った (あるいは限定になった) 時刻 */
  tLost: number | null;
  /** 2 年間に起こした事故の件数 */
  crashes: number;
  /** 直近の事故の時刻 (描画用) */
  lastCrash: number | null;
}

export interface SeriesPoint {
  t: number;
  /** 事故の累計 (1,000 人あたり) */
  crashes: number;
  /** 試験で免許を失った人の累計 (1,000 人あたり、限定免許を含まない) */
  lost: number;
}

export interface SimState {
  params: SimParams;
  policy: Policy;
  drivers: Driver[];
  st: DriverState[];
  t: number;
  /** 延べ受検回数 */
  attempts: number;
  series: SeriesPoint[];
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

function normal(rand: () => number): number {
  const u = Math.max(1e-12, rand());
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

// ---- ドライバーをつくる ----

/** 事故の起こしやすさのばらつき (対数の標準偏差) */
const RISK_SIGMA = 0.9;

/** 衰え d から、課題ごとの失敗確率 (1 回あたり) を決める */
export function itemProbs(d: number): ItemProbs {
  return {
    stop: 0.02 + 0.3 * d,
    turn: 0.04 + 0.22 * d,
    step: 0.02 + 0.14 * d,
    speed: 0.05 + 0.2 * d,
    signal: 0.002 + 0.025 * d,
    misc: 0.05 + 0.25 * d,
    check: 0.08 + 0.42 * d,
    pedal: 0.04 + 0.32 * d,
  };
}

export function makeDrivers(p: SimParams): Driver[] {
  const rand = mulberry32(p.seed);
  const list: Driver[] = [];
  const w = clamp(p.visible, 0, 1);
  for (let i = 0; i < p.drivers; i++) {
    const r = rand();
    const age: AgeBand = r < p.ageMix[0] ? 0 : r < p.ageMix[0] + p.ageMix[1] ? 1 : 2;
    const zSkill = normal(rand);
    const zOther = normal(rand);
    const decline = clamp(p.declineMean[age] + 0.16 * zSkill, 0, 1);
    // 平均を baseRisk に保つため -σ²/2 で補正する
    const logRisk = RISK_SIGMA * (Math.sqrt(w) * zSkill + Math.sqrt(1 - w) * zOther) - (RISK_SIGMA * RISK_SIGMA) / 2;
    const risk = p.baseRisk[age] * Math.exp(logRisk);
    // 課題ごとの得手不得手 (同じ衰えでも、苦手な課題は人によって違う)
    const base = itemProbs(decline);
    const idio = () => Math.exp(0.35 * normal(rand) - 0.06);
    const probs: ItemProbs = {
      stop: clamp(base.stop * idio(), 0, 0.95),
      turn: clamp(base.turn * idio(), 0, 0.95),
      step: clamp(base.step * idio(), 0, 0.95),
      speed: clamp(base.speed * idio(), 0, 0.95),
      signal: clamp(base.signal * idio(), 0, 0.95),
      misc: clamp(base.misc * idio(), 0, 0.95),
      check: clamp(base.check * idio(), 0, 0.95),
      pedal: clamp(base.pedal * idio(), 0, 0.95),
    };
    const firstTest = rand() * FIRST_TEST_SPREAD;
    const returns = rand() < 0.04 + 0.13 * decline;
    const attempts: AttemptDraws[] = [];
    const giveUpDraw: number[] = [];
    for (let k = 0; k < MAX_ATTEMPTS; k++) {
      attempts.push({
        day: Math.exp(0.3 * normal(rand) - 0.045),
        stop: rand(),
        turn: [rand(), rand()],
        step: rand(),
        speed: rand(),
        signal: rand(),
        misc: [rand(), rand()],
        check: [rand(), rand(), rand()],
        pedal: rand(),
      });
      giveUpDraw.push(rand());
    }
    // 2 年間の事故 (ポアソン過程)。免許を失った後の事故は起きない
    const accidents: { t: number; u: number }[] = [];
    const perMonth = risk / 12;
    let t = 0;
    for (;;) {
      t += -Math.log(Math.max(1e-12, rand())) / perMonth;
      if (t >= TOTAL_MONTHS) break;
      accidents.push({ t, u: rand() });
    }
    list.push({ id: i, age, decline, risk, p: probs, firstTest, returns, attempts, giveUpDraw, accidents });
  }
  return list;
}

// ---- 採点 ----

export interface ScoreResult {
  score: number;
  /** 一発で不合格になったか (信号無視など) */
  instantFail: boolean;
}

/** 1 回の試験の点数。同じ draws でも rules によって点数が変わる */
export function scoreAttempt(probs: ItemProbs, a: AttemptDraws, rules: Rules): ScoreResult {
  const k = a.day;
  const f = (p: number) => Math.min(0.97, p * k);
  let ded = 0;
  let instantFail = false;
  // 一時停止: 停止線を大きく越える (大) か、少し越える (小)
  if (a.stop < f(probs.stop)) {
    if (!Number.isFinite(rules.stopBig)) instantFail = true;
    else ded += rules.stopBig;
  } else if (a.stop < f(probs.stop * 2.5)) {
    ded += 10;
  }
  for (const u of a.turn) if (u < f(probs.turn)) ded += 10;
  if (a.step < f(probs.step)) ded += 20;
  if (a.speed < f(probs.speed)) ded += 10;
  for (const u of a.misc) if (u < f(probs.misc)) ded += 10;
  if (rules.check > 0) for (const u of a.check) if (u < f(probs.check)) ded += rules.check;
  if (rules.pedalTask && a.pedal < f(probs.pedal)) ded += 20;
  if (a.signal < f(probs.signal)) instantFail = true;
  return { score: instantFail ? 0 : Math.max(0, 100 - ded), instantFail };
}

/** 落ちた人が受け直すのをあきらめる確率 */
export function giveUpProb(d: number): number {
  return 0.15 + 0.25 * d;
}

// ---- シミュレーション ----

export function createSim(params: SimParams, policy: Policy, drivers?: Driver[]): SimState {
  const list = drivers ?? makeDrivers(params);
  const s: SimState = {
    params,
    policy,
    drivers: list,
    st: list.map((d) => ({
      status: "waiting",
      tries: 0,
      next: d.firstTest,
      score: null,
      tLost: null,
      crashes: 0,
      lastCrash: null,
    })),
    t: 0,
    attempts: 0,
    series: [],
  };
  record(s);
  return s;
}

export function isDriving(status: Status): boolean {
  return status === "waiting" || status === "retake" || status === "passed" || status === "limited";
}

function record(s: SimState) {
  const per = 1000 / s.drivers.length;
  let crashes = 0;
  let lost = 0;
  for (const st of s.st) {
    crashes += st.crashes;
    if (st.status === "lost") lost++;
  }
  s.series.push({ t: s.t, crashes: crashes * per, lost: lost * per });
}

export function isFinished(s: SimState): boolean {
  return s.t >= TOTAL_MONTHS - 1e-9;
}

function fail(s: SimState, i: number, t: number) {
  const st = s.st[i];
  st.tLost = t;
  st.status = s.policy.supportCar ? "limited" : "lost";
}

function takeTest(s: SimState, i: number) {
  const d = s.drivers[i];
  const st = s.st[i];
  const draws = d.attempts[Math.min(st.tries, MAX_ATTEMPTS - 1)];
  const r = scoreAttempt(d.p, draws, s.policy.rules);
  const k = st.tries;
  st.tries++;
  s.attempts++;
  st.score = r.score;
  if (r.score >= s.params.passMark) {
    st.status = "passed";
    return;
  }
  const nextT = st.next + RETAKE_GAP;
  const outOfTries = st.tries >= s.policy.maxAttempts || st.tries >= MAX_ATTEMPTS;
  const pastDeadline = nextT > d.firstTest + DEADLINE;
  const givesUp = d.giveUpDraw[k] < giveUpProb(d.decline);
  if (outOfTries || pastDeadline || givesUp) {
    fail(s, i, st.next);
  } else {
    st.status = "retake";
    st.next = nextT;
  }
}

export function step(s: SimState, dt: number = DT) {
  if (isFinished(s)) return;
  const t0 = s.t;
  const t1 = Math.min(TOTAL_MONTHS, t0 + dt);
  const cut = s.params.supportCarCut;
  for (let i = 0; i < s.drivers.length; i++) {
    const d = s.drivers[i];
    const st = s.st[i];
    // 試験 (と、試験を受けずに返す人)
    while ((st.status === "waiting" || st.status === "retake") && st.next < t1) {
      if (st.status === "waiting" && d.returns) {
        st.status = "returned";
        st.tLost = st.next;
        break;
      }
      takeTest(s, i);
    }
    // 事故
    for (const a of d.accidents) {
      if (a.t < t0 || a.t >= t1) continue;
      // 同じ刻みの中で免許を失った人も、失う前の事故は数える
      const before = st.tLost !== null && a.t < st.tLost;
      if (!isDriving(st.status) && !before) continue;
      if (st.status === "limited" && !before && a.u < cut) continue;
      st.crashes++;
      st.lastCrash = a.t;
    }
  }
  s.t = t1;
  // 0.25 か月ごとに記録
  if (Math.floor(s.t * 4 + 1e-9) !== Math.floor(t0 * 4 + 1e-9)) record(s);
}

export function runToEnd(s: SimState): SimState {
  // 描画しないときは大きな刻みで進めても結果は同じ (試験と事故は時刻で判定している)
  while (!isFinished(s)) step(s, 0.25);
  return s;
}

// ---- 集計 ----

export interface SimStats {
  t: number;
  drivers: number;
  /** 受けずに返した人 (1,000 人あたり) */
  returned: number;
  /** 試験で免許を失った人 (1,000 人あたり) */
  lost: number;
  /** サポカー限定になった人 (1,000 人あたり) */
  limited: number;
  /** 合格した人 (1,000 人あたり) */
  passed: number;
  /** 1 回目で受かった割合 (受けた人のうち) */
  firstPassRate: number;
  /** 1 回あたりの合格率 (延べ) */
  perAttemptPass: number;
  /** 合格者のうち、受け直して受かった割合 */
  retakePassShare: number;
  /** 延べ受検回数 (1,000 人あたり) */
  attempts: number;
  /** 試験官の時間 (いまの試験で 1,000 人が 1 回ずつ受けた時間 = 100) */
  examinerTime: number;
  /** 2 年間の人身事故 (1,000 人あたり、全員) */
  crashes: number;
  /** 合格者の 2 年間の人身事故 (10 万人あたり) */
  passerPer100k: number;
  /** 試験で止めた事故 (期待値、1,000 人あたり)。免許を失った (限定になった) 後の残り期間の分 */
  prevented: number;
  /** 免許を失った人のうち、違反歴のない 75 歳以上の平均より事故を起こしにくい人の割合 */
  safeLostShare: number;
  /** 事故 1 件を防ぐために免許を失う人の数 */
  lostPerPrevented: number;
  /** 車がないと暮らせない地域で、移動の足を失った人 (1,000 人あたり) */
  strandedRural: number;
  /** 事故の起こしやすさが上位 10% の人のうち、免許を失った (限定を含む) 割合 */
  topRiskStopped: number;
}

export function getStats(s: SimState): SimStats {
  const n = s.drivers.length;
  const per = 1000 / n;
  let returned = 0;
  let lost = 0;
  let limited = 0;
  let passed = 0;
  let tested = 0;
  let firstPass = 0;
  let passes = 0;
  let retakePass = 0;
  let crashes = 0;
  let passerCrashes = 0;
  let prevented = 0;
  let safeLost = 0;
  const cut = s.params.supportCarCut;
  for (let i = 0; i < n; i++) {
    const d = s.drivers[i];
    const st = s.st[i];
    crashes += st.crashes;
    if (st.tries > 0) tested++;
    if (st.status === "returned") returned++;
    if (st.status === "passed") {
      passed++;
      passes++;
      passerCrashes += st.crashes;
      if (st.tries === 1) firstPass++;
      else retakePass++;
    }
    if ((st.status === "lost" || st.status === "limited") && st.tLost !== null) {
      const remaining = Math.max(0, TOTAL_MONTHS - st.tLost) / 12;
      const factor = st.status === "limited" ? cut : 1;
      prevented += d.risk * remaining * factor;
      if (st.status === "lost") {
        lost++;
        if (d.risk < REFERENCE_RATE) safeLost++;
      } else limited++;
    }
  }
  // 事故の起こしやすさの上位 10%
  const order = s.drivers.map((d, i) => i).sort((a, b) => s.drivers[b].risk - s.drivers[a].risk);
  const top = order.slice(0, Math.max(1, Math.round(n * 0.1)));
  const topStopped = top.filter((i) => s.st[i].status === "lost" || s.st[i].status === "limited").length;
  const preventedPer = prevented * per;
  return {
    t: s.t,
    drivers: n,
    returned: returned * per,
    lost: lost * per,
    limited: limited * per,
    passed: passed * per,
    firstPassRate: tested > 0 ? firstPass / tested : 0,
    perAttemptPass: s.attempts > 0 ? passes / s.attempts : 0,
    retakePassShare: passes > 0 ? retakePass / passes : 0,
    attempts: s.attempts * per,
    examinerTime: (s.attempts * per * s.policy.duration) / 10,
    crashes: crashes * per,
    passerPer100k: passed > 0 ? (passerCrashes / passed) * 100000 : 0,
    prevented: preventedPer,
    safeLostShare: lost > 0 ? safeLost / lost : 0,
    lostPerPrevented: preventedPer > 0 ? (lost * per) / preventedPer : Infinity,
    strandedRural: lost * per * s.params.rural,
    topRiskStopped: topStopped / top.length,
  };
}

export interface AggregateStats {
  runs: number;
  stats: SimStats;
}

function average(list: SimStats[]): SimStats {
  const avg = (f: (s: SimStats) => number) => list.reduce((a, s) => a + f(s), 0) / list.length;
  const prevented = avg((s) => s.prevented);
  const lost = avg((s) => s.lost);
  const lostCount = list.reduce((a, s) => a + s.lost, 0);
  return {
    t: avg((s) => s.t),
    drivers: avg((s) => s.drivers),
    returned: avg((s) => s.returned),
    lost,
    limited: avg((s) => s.limited),
    passed: avg((s) => s.passed),
    firstPassRate: avg((s) => s.firstPassRate),
    perAttemptPass: avg((s) => s.perAttemptPass),
    retakePassShare: avg((s) => s.retakePassShare),
    attempts: avg((s) => s.attempts),
    examinerTime: avg((s) => s.examinerTime),
    crashes: avg((s) => s.crashes),
    passerPer100k: avg((s) => s.passerPer100k),
    prevented,
    // 免許を失った人の数で重みをつけて平均する
    safeLostShare: lostCount > 0 ? list.reduce((a, s) => a + s.safeLostShare * s.lost, 0) / lostCount : 0,
    lostPerPrevented: prevented > 0 ? lost / prevented : Infinity,
    strandedRural: avg((s) => s.strandedRural),
    topRiskStopped: avg((s) => s.topRiskStopped),
  };
}

/** 乱数の種を変えた 1,000 人で最後まで回し、指標を平均する。2 つの方針には同じ人たちを使う */
export function aggregatePair(params: SimParams, a: Policy, b: Policy, runs: number): [AggregateStats, AggregateStats] {
  const la: SimStats[] = [];
  const lb: SimStats[] = [];
  for (let r = 0; r < runs; r++) {
    const p = { ...params, seed: params.seed + r * 7919 };
    const drivers = makeDrivers(p);
    la.push(getStats(runToEnd(createSim(p, a, drivers))));
    lb.push(getStats(runToEnd(createSim(p, b, drivers))));
  }
  return [
    { runs, stats: average(la) },
    { runs, stats: average(lb) },
  ];
}

export interface SweepPoint {
  passMark: number;
  lost: number;
  prevented: number;
  safeLostShare: number;
}

/** 合格点を変えたときの「免許を失う人」と「止めた事故」の関係 */
export function sweepPassMark(params: SimParams, policies: Policy[], marks: number[], runs: number): SweepPoint[][] {
  const out: SweepPoint[][] = policies.map(() => []);
  const driverSets: Driver[][] = [];
  for (let r = 0; r < runs; r++) driverSets.push(makeDrivers({ ...params, seed: params.seed + r * 7919 }));
  for (const m of marks) {
    policies.forEach((pol, k) => {
      const list: SimStats[] = [];
      for (let r = 0; r < runs; r++) {
        const p = { ...params, seed: params.seed + r * 7919, passMark: m };
        list.push(getStats(runToEnd(createSim(p, pol, driverSets[r]))));
      }
      const s = average(list);
      out[k].push({ passMark: m, lost: s.lost + s.limited, prevented: s.prevented, safeLostShare: s.safeLostShare });
    });
  }
  return out;
}
