/**
 * インフルエンザの学級閉鎖のシミュレーション: 純粋な計算モデル。
 *
 * 単位は「人」と「日」。1 つの小学校 (6 学年 × 3 クラス × 30 人) で、
 * 1 日ずつ感染を進める。うつる場所は
 *   - 教室 (同じクラス)、学年 (同じ学年のほかのクラス)、学校全体 (休み時間・登下校)
 *   - 学校のない日 (土日・祝日・長い休み・閉鎖中) に、同じクラスの友だちと外で会うこと
 *   - 家や地域から持ち込まれること (学校の外の流行)
 * の 3 つ。毎朝、クラスごとに欠席の割合を数え、しきい値を超えたら翌日からそのクラスを閉じる。
 * 描画や React に依存しないので、ブラウザでも Node のテストでも同じコードが動く。
 */

/**
 * 子どもの状態
 *  S: かかっていない / E: うつったが、まだうつさない (潜伏) /
 *  P: 症状が出る前でうつす (登校している) / Sym: 発症して出席停止 (家で休む) /
 *  A: 症状が軽く気づかれないまま登校し、うつす / R: 治った (免疫あり)
 */
export type Phase = "S" | "E" | "P" | "Sym" | "A" | "R";

export interface Child {
  id: number;
  cls: number;
  grade: number;
  phase: Phase;
  /** いまの状態があと何日続くか */
  timer: number;
  /** 発症した当日、熱が出る前に登校してしまう */
  onsetAtSchool: boolean;
  /** 今日、インフル以外の理由で休んでいる */
  otherAbsent: boolean;
}

export type PolicyId = "none" | "late" | "standard" | "early" | "long" | "grade" | "custom";

export interface ClosureRule {
  /** 欠席がクラスのこの割合以上になったら閉じる */
  threshold: number;
  /** 閉じる日数 (土日も含めた暦の日数) */
  days: number;
  /** 同じ学年で 2 クラス以上が閉鎖になったら、学年ごと閉じる */
  gradeRule: boolean;
}

export interface Policy {
  id: PolicyId;
  label: string;
  short: string;
  description: string;
  /** null = 閉鎖しない */
  rule: ClosureRule | null;
}

export const POLICIES: Policy[] = [
  {
    id: "none",
    label: "閉鎖しない",
    short: "閉鎖なし",
    description: "発症した子は出席停止で休むが、クラスは閉じない。",
    rule: null,
  },
  {
    id: "late",
    label: "欠席 3 割で 4 日",
    short: "3 割・4 日",
    description: "30 人のクラスで 9 人が休んだら、翌日から 4 日間閉じる。遅めの判断。",
    rule: { threshold: 0.3, days: 4, gradeRule: false },
  },
  {
    id: "standard",
    label: "欠席 2 割で 4 日",
    short: "2 割・4 日",
    description: "30 人のクラスで 6 人が休んだら、翌日から 4 日間閉じる。多くの学校の目安に近い。",
    rule: { threshold: 0.2, days: 4, gradeRule: false },
  },
  {
    id: "early",
    label: "欠席 1 割で 4 日",
    short: "1 割・4 日",
    description: "30 人のクラスで 3 人が休んだら、翌日から 4 日間閉じる。早めの判断。",
    rule: { threshold: 0.1, days: 4, gradeRule: false },
  },
  {
    id: "long",
    label: "欠席 2 割で 7 日",
    short: "2 割・7 日",
    description: "しきい値は 2 割のまま、閉じる期間を 1 週間に延ばす。",
    rule: { threshold: 0.2, days: 7, gradeRule: false },
  },
  {
    id: "grade",
    label: "2 割で 4 日 + 学年閉鎖",
    short: "学年閉鎖も",
    description: "欠席 2 割で学級閉鎖。同じ学年で 2 クラスが閉鎖になったら、残りのクラスも一緒に閉じる。",
    rule: { threshold: 0.2, days: 4, gradeRule: true },
  },
  {
    id: "custom",
    label: "自分で決める",
    short: "自分で",
    description: "しきい値と日数を、下の詳細設定のスライダーで決める。",
    rule: { threshold: 0.2, days: 4, gradeRule: false },
  },
];

export function getPolicy(id: PolicyId): Policy {
  return POLICIES.find((p) => p.id === id) ?? POLICIES[0];
}

export interface SimParams {
  /** 学年の数・1 学年のクラス数・1 クラスの人数 */
  grades: number;
  classesPerGrade: number;
  classSize: number;
  /** 最初の日 (月曜日を推奨)。ISO 形式 */
  startDate: string;
  /** シミュレーションする日数 */
  days: number;
  /** 学校が休みになる日 (祝日・長期休み)。ISO 形式の日付 */
  holidays: string[];
  /** うつる強さ (1 人の感染者から 1 日にうつる確率の係数) */
  betaClass: number;
  betaGrade: number;
  betaSchool: number;
  /** 土日・祝日・長い休みに、同じクラスの友だちと外で会う強さ (教室の何倍か) */
  outsideMix: number;
  /** 閉鎖中に、同じクラスの友だちと外で会う強さ (公園・塾・学童など。教室の何倍か) */
  closedMix: number;
  /** 家や地域から持ち込まれる確率 (1 人 1 日あたり) */
  importPerDay: number;
  /** 最初からかかっている子の数 */
  initialInfected: number;
  /** 発症する (= 気づかれて休む) 割合。残りは軽くて登校を続ける */
  symptomaticShare: number;
  /** 症状の軽い子のうつす力 (発症する子に対して) */
  asymRel: number;
  /** 発症した当日、朝は元気で登校してしまう割合 */
  onsetAttend: number;
  /** 出席停止の日数 (発症後 5 日 かつ 解熱後 2 日 ≒ 6 日) */
  sickDays: number;
  /** インフル以外の理由で休む割合 (1 人 1 日あたり) */
  otherAbsentRate: number;
  /** 「自分で決める」を選んだときのしきい値と日数 */
  customThreshold: number;
  customDays: number;
  seed: number;
}

export interface SeriesPoint {
  day: number;
  /** インフルで休んでいる子 (出席停止) */
  sick: number;
  /** 閉鎖中のクラス数 */
  closed: number;
  /** これまでにかかった子の累計 */
  cum: number;
}

export interface SimState {
  params: SimParams;
  policy: PolicyId;
  rule: ClosureRule | null;
  children: Child[];
  nClasses: number;
  /** クラスごとの「この日まで閉鎖」(その日は含まない)。閉鎖していなければ 0 */
  closedUntil: number[];
  /** クラスごとの「この日から閉鎖」 */
  closedFrom: number[];
  /** 次に進める日 (0 始まり)。day === params.days で終わり */
  day: number;
  /** 直近に進めた日の種類 */
  lastDayKind: DayKind;
  infectedTotal: number;
  peakSick: number;
  peakDay: number;
  /** 出席停止で休んだ延べ人日 (登校日のみ) */
  sickPersonDays: number;
  /** 元気なのに閉鎖で登校できなかった延べ人日 (登校日のみ) */
  closedPersonDays: number;
  /** 閉鎖になったクラスの延べ数 */
  closureEvents: number;
  /** 閉鎖中だったクラス × 登校日 */
  closedClassDays: number;
  /** インフルの欠席だけではしきい値に届かず、ほかの欠席が重なって閉じた回数 */
  falseClosures: number;
  /** 学校の中でうつった数 / 外 (土日・閉鎖中の友だち) / 家や地域から */
  infSchool: number;
  infOutside: number;
  infImport: number;
  series: SeriesPoint[];
  rng: () => number;
  holidaySet: Set<string>;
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

/** 1 ステップ = 1 日 */
export const DT = 1;

const LATENT_DAYS = 1;
const PRESYM_DAYS = 1;
const ASYM_DAYS = 3;

export type DayKind = "school" | "weekend" | "holiday";

const DOW = ["日", "月", "火", "水", "木", "金", "土"];

function addDays(iso: string, n: number): Date {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d;
}

export function isoOf(params: SimParams, day: number): string {
  return addDays(params.startDate, day).toISOString().slice(0, 10);
}

/** 「12月1日(火)」 */
export function dateLabel(params: SimParams, day: number): string {
  const d = addDays(params.startDate, day);
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日(${DOW[d.getUTCDay()]})`;
}

/** 「12/1」 */
export function shortDate(params: SimParams, day: number): string {
  const d = addDays(params.startDate, day);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
}

export function dayKindOf(params: SimParams, day: number, holidaySet?: Set<string>): DayKind {
  const d = addDays(params.startDate, day);
  const dow = d.getUTCDay();
  if (dow === 0 || dow === 6) return "weekend";
  const iso = d.toISOString().slice(0, 10);
  const set = holidaySet ?? new Set(params.holidays);
  if (set.has(iso)) return "holiday";
  return "school";
}

export function ruleOf(params: SimParams, policy: PolicyId): ClosureRule | null {
  if (policy === "custom") return { threshold: params.customThreshold, days: params.customDays, gradeRule: false };
  return getPolicy(policy).rule;
}

export function createSim(params: SimParams, policy: PolicyId): SimState {
  const rng = mulberry32(params.seed);
  const nClasses = params.grades * params.classesPerGrade;
  const children: Child[] = [];
  for (let c = 0; c < nClasses; c++) {
    for (let k = 0; k < params.classSize; k++) {
      children.push({
        id: children.length,
        cls: c,
        grade: Math.floor(c / params.classesPerGrade),
        phase: "S",
        timer: 0,
        onsetAtSchool: false,
        otherAbsent: false,
      });
    }
  }
  const s: SimState = {
    params,
    policy,
    rule: ruleOf(params, policy),
    children,
    nClasses,
    closedUntil: new Array(nClasses).fill(0),
    closedFrom: new Array(nClasses).fill(0),
    day: 0,
    lastDayKind: dayKindOf(params, 0),
    infectedTotal: 0,
    peakSick: 0,
    peakDay: 0,
    sickPersonDays: 0,
    closedPersonDays: 0,
    closureEvents: 0,
    closedClassDays: 0,
    falseClosures: 0,
    infSchool: 0,
    infOutside: 0,
    infImport: 0,
    series: [],
    rng,
    holidaySet: new Set(params.holidays),
  };
  // 最初の感染者: 学校全体からランダムに選ぶ (同じ seed なら左右で同じ子)
  const n = Math.min(params.initialInfected, children.length);
  for (let i = 0; i < n; i++) {
    let ch = children[Math.floor(rng() * children.length)];
    while (ch.phase !== "S") ch = children[Math.floor(rng() * children.length)];
    infect(s, ch, rng);
    // 最初の子は潜伏の途中から
    ch.timer = 1;
  }
  s.infectedTotal = n;
  s.infImport = n;
  s.series.push(point(s, -1));
  return s;
}

function infect(s: SimState, ch: Child, rng: () => number) {
  ch.phase = "E";
  ch.timer = LATENT_DAYS;
  // 発症するかどうかは、うつった時点で決めておく (乱数の消費を左右でそろえるため)
  ch.onsetAtSchool = rng() < s.params.onsetAttend;
}

export function isClosed(s: SimState, cls: number, day: number = s.day): boolean {
  return day >= s.closedFrom[cls] && day < s.closedUntil[cls];
}

/** 閉鎖があと何日続くか (今日を含む)。閉鎖していなければ 0 */
export function closedDaysLeft(s: SimState, cls: number): number {
  const d = Math.max(0, s.day - 1);
  if (!isClosed(s, cls, d)) return 0;
  return s.closedUntil[cls] - d;
}

function countSick(s: SimState): number {
  let n = 0;
  for (const ch of s.children) if (ch.phase === "Sym") n++;
  return n;
}

function point(s: SimState, day: number): SeriesPoint {
  let closed = 0;
  if (day >= 0) for (let c = 0; c < s.nClasses; c++) if (isClosed(s, c, day)) closed++;
  return { day, sick: countSick(s), closed, cum: s.infectedTotal };
}

/** 1 日進める */
export function step(s: SimState) {
  if (isFinished(s)) return;
  const p = s.params;
  const rng = s.rng;
  const day = s.day;
  const kind = dayKindOf(p, day, s.holidaySet);
  s.lastDayKind = kind;
  const school = kind === "school";
  const nC = s.nClasses;
  const cpg = p.classesPerGrade;

  // 1) 朝: インフル以外の欠席を決める (乱数は毎日・全員ぶん引いて、左右でそろえる)
  for (const ch of s.children) ch.otherAbsent = rng() < p.otherAbsentRate;

  // 2) 朝: 欠席を数えて、閉鎖を決める (翌日から)
  if (school && s.rule) {
    const rule = s.rule;
    const absent = new Array(nC).fill(0);
    const flu = new Array(nC).fill(0);
    for (const ch of s.children) {
      if (ch.phase === "Sym") flu[ch.cls]++;
      if (ch.phase === "Sym" || ch.otherAbsent) absent[ch.cls]++;
    }
    const closing: boolean[] = new Array(nC).fill(false);
    for (let c = 0; c < nC; c++) {
      if (isClosed(s, c, day)) continue;
      if (absent[c] / p.classSize >= rule.threshold - 1e-9) {
        closing[c] = true;
        if (flu[c] / p.classSize < rule.threshold - 1e-9) s.falseClosures++;
      }
    }
    if (rule.gradeRule) {
      for (let g = 0; g < p.grades; g++) {
        let n = 0;
        for (let k = 0; k < cpg; k++) {
          const c = g * cpg + k;
          if (closing[c] || isClosed(s, c, day + 1)) n++;
        }
        if (n >= 2) for (let k = 0; k < cpg; k++) {
          const c = g * cpg + k;
          if (!isClosed(s, c, day + 1)) closing[c] = true;
        }
      }
    }
    for (let c = 0; c < nC; c++) {
      if (!closing[c]) continue;
      s.closedFrom[c] = day + 1;
      s.closedUntil[c] = day + 1 + rule.days;
      s.closureEvents++;
    }
  }

  // 3) 誰がどこでうつすか (朝の状態で数える)
  const classOpen: boolean[] = [];
  for (let c = 0; c < nC; c++) classOpen.push(school && !isClosed(s, c, day));
  const atSchool = (ch: Child) => classOpen[ch.cls] && !ch.otherAbsent && ch.phase !== "Sym";
  const weight = (ch: Child): number => {
    if (ch.phase === "P") return 1;
    if (ch.phase === "A") return p.asymRel;
    return 0;
  };
  const Ic = new Array(nC).fill(0);
  const Oc = new Array(nC).fill(0);
  const Ig = new Array(p.grades).fill(0);
  let Is = 0;
  for (const ch of s.children) {
    // 発症の当日、朝だけ登校してしまう子
    const onsetToday = ch.phase === "Sym" && ch.timer === p.sickDays && ch.onsetAtSchool;
    if (onsetToday && classOpen[ch.cls]) {
      Ic[ch.cls] += 0.5;
      Ig[ch.grade] += 0.5;
      Is += 0.5;
      continue;
    }
    const w = weight(ch);
    if (w === 0) continue;
    if (atSchool(ch)) {
      Ic[ch.cls] += w;
      Ig[ch.grade] += w;
      Is += w;
    } else if (!ch.otherAbsent) {
      Oc[ch.cls] += w;
    }
  }

  // 4) うつる (乱数は全員ぶん引く)
  const newly: Child[] = [];
  const where: number[] = [];
  for (const ch of s.children) {
    const u = rng();
    if (ch.phase !== "S") continue;
    let lSchool = 0;
    let lOut = 0;
    if (atSchool(ch)) {
      lSchool =
        p.betaClass * Ic[ch.cls] +
        p.betaGrade * (Ig[ch.grade] - Ic[ch.cls]) +
        p.betaSchool * (Is - Ig[ch.grade]);
    } else if (!ch.otherAbsent) {
      lOut = (school ? p.closedMix : p.outsideMix) * p.betaClass * Oc[ch.cls];
    }
    const lImp = p.importPerDay;
    const lam = lSchool + lOut + lImp;
    if (lam <= 0) continue;
    const prob = 1 - Math.exp(-lam);
    if (u < prob) {
      newly.push(ch);
      // どこでうつったか (確率の比で割り振る)
      const r = (u / prob) * lam;
      where.push(r < lSchool ? 0 : r < lSchool + lOut ? 1 : 2);
    }
  }

  // 5) 状態を進める
  for (const ch of s.children) {
    if (ch.phase === "S" || ch.phase === "R") continue;
    ch.timer--;
    if (ch.timer > 0) continue;
    if (ch.phase === "E") {
      ch.phase = "P";
      ch.timer = PRESYM_DAYS;
    } else if (ch.phase === "P") {
      if (rng() < p.symptomaticShare) {
        ch.phase = "Sym";
        ch.timer = p.sickDays;
      } else {
        ch.phase = "A";
        ch.timer = ASYM_DAYS;
      }
    } else {
      ch.phase = "R";
    }
  }
  for (let i = 0; i < newly.length; i++) {
    infect(s, newly[i], rng);
    if (where[i] === 0) s.infSchool++;
    else if (where[i] === 1) s.infOutside++;
    else s.infImport++;
  }
  s.infectedTotal += newly.length;

  // 6) 集計 (その日の朝の状態で数えた欠席)
  if (school) {
    for (const ch of s.children) {
      if (ch.phase === "Sym") s.sickPersonDays++;
      else if (!classOpen[ch.cls]) s.closedPersonDays++;
    }
    for (let c = 0; c < nC; c++) if (!classOpen[c]) s.closedClassDays++;
  }
  const pt = point(s, day);
  if (pt.sick > s.peakSick) {
    s.peakSick = pt.sick;
    s.peakDay = day;
  }
  s.series.push(pt);
  s.day++;
}

export function isFinished(s: SimState): boolean {
  return s.day >= s.params.days;
}

export function runToEnd(s: SimState): SimState {
  while (!isFinished(s)) step(s);
  return s;
}

export interface SimStats {
  day: number;
  n: number;
  infectedTotal: number;
  attackRate: number;
  sickNow: number;
  closedNow: number;
  peakSick: number;
  peakDay: number;
  sickPersonDays: number;
  closedPersonDays: number;
  /** 1 人あたり、閉鎖で休んだ登校日 */
  closedDaysPerChild: number;
  /** 1 人あたり、出席停止と閉鎖を合わせて休んだ登校日 */
  missedDaysPerChild: number;
  closureEvents: number;
  closedClassDays: number;
  falseClosures: number;
  infSchool: number;
  infOutside: number;
  infImport: number;
}

export function getStats(s: SimState): SimStats {
  const n = s.children.length;
  const last = s.series[s.series.length - 1];
  return {
    day: s.day,
    n,
    infectedTotal: s.infectedTotal,
    attackRate: s.infectedTotal / n,
    sickNow: last.sick,
    closedNow: last.closed,
    peakSick: s.peakSick,
    peakDay: s.peakDay,
    sickPersonDays: s.sickPersonDays,
    closedPersonDays: s.closedPersonDays,
    closedDaysPerChild: s.closedPersonDays / n,
    missedDaysPerChild: (s.closedPersonDays + s.sickPersonDays) / n,
    closureEvents: s.closureEvents,
    closedClassDays: s.closedClassDays,
    falseClosures: s.falseClosures,
    infSchool: s.infSchool,
    infOutside: s.infOutside,
    infImport: s.infImport,
  };
}

export interface AggregateStats {
  runs: number;
  infectedTotal: number;
  attackRate: number;
  peakSick: number;
  sickPersonDays: number;
  closedPersonDays: number;
  closedDaysPerChild: number;
  missedDaysPerChild: number;
  closureEvents: number;
  closedClassDays: number;
  falseClosures: number;
  infSchool: number;
  infOutside: number;
  infImport: number;
  /** 1 回でもピークの欠席が全校の 1 割を超えた割合 */
  bigOutbreakShare: number;
}

/** 乱数を変えて何回も回した平均 */
export function aggregate(params: SimParams, policy: PolicyId, runs: number): AggregateStats {
  const acc: AggregateStats = {
    runs,
    infectedTotal: 0,
    attackRate: 0,
    peakSick: 0,
    sickPersonDays: 0,
    closedPersonDays: 0,
    closedDaysPerChild: 0,
    missedDaysPerChild: 0,
    closureEvents: 0,
    closedClassDays: 0,
    falseClosures: 0,
    infSchool: 0,
    infOutside: 0,
    infImport: 0,
    bigOutbreakShare: 0,
  };
  for (let i = 0; i < runs; i++) {
    const st = getStats(runToEnd(createSim({ ...params, seed: params.seed + i * 7919 }, policy)));
    acc.infectedTotal += st.infectedTotal;
    acc.attackRate += st.attackRate;
    acc.peakSick += st.peakSick;
    acc.sickPersonDays += st.sickPersonDays;
    acc.closedPersonDays += st.closedPersonDays;
    acc.closedDaysPerChild += st.closedDaysPerChild;
    acc.missedDaysPerChild += st.missedDaysPerChild;
    acc.closureEvents += st.closureEvents;
    acc.closedClassDays += st.closedClassDays;
    acc.falseClosures += st.falseClosures;
    acc.infSchool += st.infSchool;
    acc.infOutside += st.infOutside;
    acc.infImport += st.infImport;
    acc.bigOutbreakShare += st.peakSick >= st.n * 0.1 ? 1 : 0;
  }
  for (const k of Object.keys(acc) as (keyof AggregateStats)[]) {
    if (k !== "runs") acc[k] /= runs;
  }
  return acc;
}

export interface TradeoffPoint {
  threshold: number;
  days: number;
  attackRate: number;
  closedDaysPerChild: number;
  missedDaysPerChild: number;
}

export interface TradeoffSeries {
  days: number;
  points: TradeoffPoint[];
}

/**
 * しきい値と閉鎖日数を変えたときの「感染した割合」と「閉鎖で休んだ日数」。
 * days ごとに 1 本の線になる。閉鎖なしの点は別に返す。
 */
export function sweepTradeoff(
  params: SimParams,
  thresholds: number[],
  daysList: number[],
  runs: number,
): { none: TradeoffPoint; lines: TradeoffSeries[] } {
  const a0 = aggregate(params, "none", runs);
  const none: TradeoffPoint = {
    threshold: 1,
    days: 0,
    attackRate: a0.attackRate,
    closedDaysPerChild: 0,
    missedDaysPerChild: a0.missedDaysPerChild,
  };
  const lines = daysList.map((days) => ({
    days,
    points: thresholds.map((threshold) => {
      const a = aggregate({ ...params, customThreshold: threshold, customDays: days }, "custom", runs);
      return {
        threshold,
        days,
        attackRate: a.attackRate,
        closedDaysPerChild: a.closedDaysPerChild,
        missedDaysPerChild: a.missedDaysPerChild,
      };
    }),
  }));
  return { none, lines };
}
