import type { PolicyId, SimParams } from "./model";

export interface Scenario {
  id: string;
  name: string;
  description: string;
  params: SimParams;
  left: PolicyId;
  right: PolicyId;
}

const base: SimParams = {
  lines: 5,
  stationsPerLine: 16,
  years: 10,
  budget: 30,
  baseCost: 2,
  reinforceShare: 0.3,
  reinforceCost: 4,
  mismatchShare: 0.15,
  mismatchCost: 2,
  riderMedian: 4,
  riderSigma: 1,
  narrowShare: 0.25,
  drinkShare: 0.2,
  passShare: 0.3,
  fallPerRider: 0.3,
  contactBase: 0.008,
  pushPerRider: 0.0005,
  startEquippedAbove: 20,
  cheapBudgetShare: 0.2,
  seed: 20261204,
};

export const scenarios: Scenario[] = [
  {
    id: "city",
    name: "都心の路線網",
    description:
      "5 路線 80 駅 160 番線の路線網。1 日 20 万人以上の大きな駅にはもうホームドアがある。ホームドアの予算は年 30 億円 (1 番線あたり平均 3 億円ほどなので、年に 10 番線前後)。2027 年度から 10 年間、どの番線から付けていくか。",
    params: base,
    left: "riders",
    right: "risk",
  },
  {
    id: "count",
    name: "番線の数で目標を測ると",
    description:
      "同じ路線網で、国の目標のように「整備した番線の数」を競うとどうなるか。安い番線から付ければ数は伸びる。では防げる命は。",
    params: base,
    left: "cheap",
    right: "risk",
  },
  {
    id: "double",
    name: "事件を受けて予算を倍に",
    description:
      "突き落とし事件をきっかけに、予算を年 60 億円に増やした場合。順番の違いはまだ効くのか。",
    params: { ...base, budget: 60 },
    left: "riders",
    right: "risk",
  },
  {
    id: "suburb",
    name: "郊外の私鉄",
    description:
      "利用者が少ない駅ばかりの路線網 (中央値 1.5 万人)。最初からホームドアのある駅はなく、予算は年 10 億円。急行の通過駅が多い。ホームドアが行き渡るのは何十年先か。安い対策を先に配ると何が変わるか。",
    params: {
      ...base,
      lines: 4,
      riderMedian: 1.5,
      riderSigma: 0.8,
      budget: 10,
      passShare: 0.45,
      drinkShare: 0.1,
      startEquippedAbove: 99,
    },
    left: "riders",
    right: "mixed",
  },
];

export function getScenario(id: string): Scenario {
  return scenarios.find((s) => s.id === id) ?? scenarios[0];
}
