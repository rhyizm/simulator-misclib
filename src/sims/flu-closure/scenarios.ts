import type { PolicyId, SimParams } from "./model";

/** 連続する日付の範囲を ISO の配列にする (end を含む) */
function dateRange(start: string, end: string): string[] {
  const out: string[] = [];
  const d = new Date(`${start}T00:00:00Z`);
  const e = new Date(`${end}T00:00:00Z`);
  while (d <= e) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export interface Scenario {
  id: string;
  name: string;
  description: string;
  params: SimParams;
  /** このシナリオを選んだときに左右に並べる方針 */
  left: PolicyId;
  right: PolicyId;
}

const base: Omit<SimParams, "startDate" | "days" | "holidays" | "importPerDay" | "initialInfected" | "seed"> = {
  grades: 6,
  classesPerGrade: 3,
  classSize: 30,
  // 教室で 1 人の感染者から 1 日にうつる確率の係数。クラス 30 人なら 1 日あたり約 0.75 人にうつる
  betaClass: 0.026,
  // 同じ学年のほかのクラス (60 人) から 約 0.27 人
  betaGrade: 0.0045,
  // 学校全体 (残りの 450 人) から 約 0.18 人
  betaSchool: 0.0004,
  // 学校のない日に同じクラスの友だちと外で会う強さ (教室の 25%)
  outsideMix: 0.25,
  // 閉鎖中も、ふだんの休みの日と同じくらいは友だちと会う
  closedMix: 0.25,
  symptomaticShare: 0.7,
  asymRel: 0.5,
  onsetAttend: 0.3,
  sickDays: 6,
  otherAbsentRate: 0.015,
  customThreshold: 0.15,
  customDays: 5,
};

export const scenarios: Scenario[] = [
  {
    id: "autumn",
    name: "2 学期のふつうの流行",
    description:
      "10 月 19 日 (月) から 8 週間。6 学年 × 3 クラス × 30 人 = 540 人の小学校に、地域の流行から少しずつインフルエンザが持ち込まれる。祝日は 11/3 と 11/23。",
    params: {
      ...base,
      startDate: "2026-10-19",
      days: 56,
      holidays: ["2026-11-03", "2026-11-23"],
      importPerDay: 0.0012,
      initialInfected: 2,
      seed: 20261225,
    },
    left: "none",
    right: "standard",
  },
  {
    id: "early",
    name: "8 月に流行入りした年",
    description:
      "2026 年は 8 月に全国で流行入りした。夏休み明けの 9 月 1 日 (火) から 8 週間。地域の流行がすでに大きく、持ち込みが 2 倍。9/21〜23 のシルバーウィークと 10/12 の祝日は学校が休み。",
    params: {
      ...base,
      startDate: "2026-08-31",
      days: 56,
      holidays: ["2026-08-31", "2026-09-21", "2026-09-22", "2026-09-23", "2026-10-12"],
      importPerDay: 0.0024,
      initialInfected: 3,
      seed: 20260901,
    },
    left: "standard",
    right: "early",
  },
  {
    id: "strong",
    name: "感染力の強い型",
    description:
      "前の冬に広がった H3N2「サブクレード K」のように、うつりやすく、症状の軽い子が多い型。教室でうつる強さが 1.4 倍、症状が出る子は 6 割。学級閉鎖は追いつくのか。",
    params: {
      ...base,
      betaClass: base.betaClass * 1.4,
      betaGrade: base.betaGrade * 1.4,
      betaSchool: base.betaSchool * 1.4,
      symptomaticShare: 0.6,
      startDate: "2026-10-19",
      days: 56,
      holidays: ["2026-11-03", "2026-11-23"],
      importPerDay: 0.0012,
      initialInfected: 2,
      seed: 20261226,
    },
    left: "standard",
    right: "grade",
  },
  {
    id: "winter",
    name: "冬休みをはさむ 12 月",
    description:
      "12 月 1 日 (火) から 8 週間。12 月 25 日から 1 月 7 日までの冬休みは、学校全体が 2 週間閉じるのと同じ。そのあいだも家族や地域からの持ち込みは続く。",
    params: {
      ...base,
      startDate: "2026-11-30",
      days: 56,
      holidays: [...dateRange("2026-12-25", "2027-01-07"), "2027-01-11"],
      importPerDay: 0.0016,
      initialInfected: 4,
      seed: 20261201,
    },
    left: "none",
    right: "standard",
  },
];

export function getScenario(id: string): Scenario {
  return scenarios.find((s) => s.id === id) ?? scenarios[0];
}
