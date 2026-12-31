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
  years: 5,
  nominal: 24,
  margin: 4.5,
  sdDay: 1.2,
  sdTruck: 1.8,
  sdCylinder: 1.0,
  fraudShift: 0,
  fraudSd: 1.0,
  fraudDayRate: 0.15,
  fraudTruckShare: 0.45,
  investigateCatch: 0.5,
  auditCatch: 0.06,
  autoCatch: 0.9,
  whistle: 0.002,
  seed: 20261231,
};

export const scenarios: Scenario[] = [
  {
    id: "same",
    name: "強度が変わらない混入",
    description:
      "サイロに残った別の種類のセメントを、ときどき混ぜて出荷する。28 日強度は平均では変わらず、混ぜる量の違いで少しばらつくだけ。「混ぜても強度に問題はない」という現場の判断に近い場合。",
    params: { ...base, fraudShift: 0 },
    left: "test",
    right: "audit",
  },
  {
    id: "weaker",
    name: "強度が 1 割落ちる手抜き",
    description:
      "セメントを減らす・水を足すなどで、不正な車の 28 日強度が平均 2.5 N/mm² (呼び強度 24 の約 1 割) 下がる場合。強度試験の出番。",
    params: { ...base, fraudShift: -2.5, seed: 20261232 },
    left: "test",
    right: "test50",
  },
  {
    id: "much",
    name: "強度が 2 割落ちる手抜き",
    description: "不正な車の 28 日強度が平均 5 N/mm² 下がる、もっと大胆な手抜き。それでも配合強度の割増し (4.5) とほぼ同じ幅。",
    params: { ...base, fraudShift: -5, seed: 20261233 },
    left: "test",
    right: "auto",
  },
  {
    id: "tight",
    name: "余裕の小さい工場",
    description:
      "配合強度の割増しを JIS の考え方でぎりぎりの 3.0 N/mm² にしている工場。ふつうの生コンでもまれに不合格が出る。不正は強度を 1 割下げる。",
    params: { ...base, margin: 3.0, fraudShift: -2.5, seed: 20261234 },
    left: "test",
    right: "all",
  },
];

export function getScenario(id: string): Scenario {
  return scenarios.find((s) => s.id === id) ?? scenarios[0];
}
