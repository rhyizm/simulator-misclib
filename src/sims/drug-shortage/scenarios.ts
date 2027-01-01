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

const base: SimParams = {
  startDate: "2027-04-01",
  months: 120,
  seed: 20270101,
  makersMin: 2,
  makersMax: 6,
  costRatioMin: 0.6,
  costRatioMax: 0.92,
  costInflation: 0.02,
  discountBase: 0.01,
  discountPerMaker: 0.012,
  companyHazard: 0.0015,
  hazardLossMult: 4,
  productHazard: 0.003,
  forcedHalt: null,
};

export const scenarios: Scenario[] = [
  {
    id: "now",
    name: "いまから 10 年",
    description:
      "2027 年 4 月から 10 年間。12 種類の後発医薬品を 8 つの会社が 2〜6 社ずつ作っている。原価は毎年 2% ずつ上がる。すでに赤字すれすれの品目もある。",
    params: base,
    left: "frozen",
    right: "current",
  },
  {
    id: "inflation",
    name: "円安で原価が上がり続ける",
    description:
      "原薬の多くは海外から買っている。円安と人件費で原価が毎年 5% 上がる 10 年。薬価を下げなくても、赤字の品目は増えていく。",
    params: { ...base, costInflation: 0.05, seed: 20270102 },
    left: "current",
    right: "floor",
  },
  {
    id: "scandal",
    name: "大手 1 社の業務停止",
    description:
      "2027 年 10 月、いちばん多くの品目を作っている会社で品質の不正が見つかり、1 年半の業務停止になる (2020〜21 年の小林化工・日医工のように)。客はほかの会社へ殺到する。",
    params: { ...base, forcedHalt: { month: 6, months: 18 }, seed: 20270103 },
    left: "current",
    right: "reserve",
  },
  {
    id: "few",
    name: "作る会社が少ない薬",
    description:
      "どの薬も 1〜3 社しか作っていない世界。値引き競争は弱く薬価はあまり下がらないが、1 社が止まるだけで棚が空く。",
    params: { ...base, makersMin: 1, makersMax: 3, seed: 20270104 },
    left: "current",
    right: "rescue",
  },
];

export function getScenario(id: string): Scenario {
  return scenarios.find((s) => s.id === id) ?? scenarios[0];
}
