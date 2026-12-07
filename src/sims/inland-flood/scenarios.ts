import type { PolicyId, SimParams } from "./model";

export interface Scenario {
  id: string;
  name: string;
  description: string;
  params: SimParams;
  /** このシナリオを選んだときに左右に並べる方針 */
  left: PolicyId;
  right: PolicyId;
}

const people: Omit<SimParams, "flood" | "forecastAt" | "warnAt" | "seed"> = {
  carShare: 0.5,
  elderlyShare: 0.22,
  night: false,
  throughPerHour: 12,
  throughUntil: 180,
  closeUnderpass: false,
  noticeProb: 0.9,
};

/** 千葉豪雨 (2026 年 8 月) のような、短時間に 1 時間 100 mm 級が来る雨 */
const burst: SimParams["flood"]["rain"] = [
  [0, 8],
  [30, 20],
  [45, 45],
  [55, 95],
  [70, 115],
  [90, 100],
  [110, 55],
  [125, 25],
  [150, 5],
  [300, 0],
];

export const scenarios: Scenario[] = [
  {
    id: "burst",
    name: "1 時間 100 mm の夕立",
    description:
      "8 月の千葉豪雨のように、降り始めてから 1 時間足らずで 1 時間 100 mm を超える雨。下水道は 1 時間 50 mm まで。45 分に大雨の予測、60 分に記録的短時間大雨情報と避難指示。水は 30 分ほどで道にあふれ、窪地とアンダーパスにたまる。",
    params: {
      ...people,
      flood: { rain: burst, drainCap: 50, upstream: 3, riverBreachAt: null, riverPeak: 0, durationMin: 300 },
      forecastAt: 45,
      warnAt: 60,
      seed: 20261207,
    },
    left: "evacLate",
    right: "inPlace",
  },
  {
    id: "night",
    name: "同じ雨が夜に",
    description:
      "同じ雨が夜 9 時に降る。暗くて水の中の側溝やふたの外れたマンホールが見えず、歩く危険は 2 倍、歩く速さは 2 割落ちる。運転手が冠水に気づきにくい。通り抜ける車は昼の半分。",
    params: {
      ...people,
      night: true,
      throughPerHour: 6,
      flood: { rain: burst, drainCap: 50, upstream: 3, riverBreachAt: null, riverPeak: 0, durationMin: 300 },
      forecastAt: 45,
      warnAt: 60,
      seed: 20261207,
    },
    left: "evacLate",
    right: "inPlace",
  },
  {
    id: "band",
    name: "線状降水帯で 3 時間",
    description:
      "1 時間 60〜80 mm の雨が 3 時間続く。半日前から予測が出ているので、降り始め (0 分) に「早め」の方針が動ける。避難指示は 50 分。水は 1 時間目からじわじわ深くなる。",
    params: {
      ...people,
      flood: {
        rain: [
          [0, 30],
          [30, 60],
          [60, 75],
          [120, 80],
          [180, 70],
          [210, 30],
          [240, 5],
          [360, 0],
        ],
        drainCap: 50,
        upstream: 3,
        riverBreachAt: null,
        riverPeak: 0,
        durationMin: 360,
      },
      forecastAt: 0,
      warnAt: 50,
      seed: 20261207,
    },
    left: "evacEarly",
    right: "inPlaceEarly",
  },
  {
    id: "river",
    name: "内水のあとに川もあふれる",
    description:
      "線状降水帯の雨のあと、180 分に南の川の堤防があふれて (外水氾濫)、1 時間半かけて町に川の水が入ってくる。窪地の底では深さ 3 m を超え、2 階の床に届く。政府の報告書が「今後の課題」とした、内水と外水が続けて起きる場合。",
    params: {
      ...people,
      flood: {
        rain: [
          [0, 30],
          [30, 60],
          [60, 75],
          [120, 80],
          [180, 70],
          [210, 30],
          [240, 5],
          [420, 0],
        ],
        drainCap: 50,
        upstream: 3,
        riverBreachAt: 180,
        riverPeak: 3.0,
        durationMin: 420,
      },
      throughUntil: 180,
      forecastAt: 0,
      warnAt: 50,
      seed: 20261207,
    },
    left: "inPlace",
    right: "evacEarly",
  },
];

export function getScenario(id: string): Scenario {
  return scenarios.find((s) => s.id === id) ?? scenarios[0];
}
