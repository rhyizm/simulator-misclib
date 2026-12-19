import type { PolicyId, SimParams } from "./model";

export interface Scenario {
  id: string;
  name: string;
  description: string;
  params: SimParams;
  /** このシナリオを選んだときに左右に並べる世界 */
  left: PolicyId;
  right: PolicyId;
}

const base: SimParams = {
  buildings: 5,
  unitsPerBuilding: 24,
  houseFill: 0.55,
  parcels: 150,
  awayShare: 0.55,
  homeProbAway: [0.4, 0.45, 0.88],
  homeProbHome: [0.92, 0.9, 0.94],
  // 国交省の調査 (2026 年 10 月, 大手 3 社) で 30.9%
  diverseShare: 0.31,
  selection: 0.5,
  aptOkihaiAllowed: 0.4,
  lockersPerBuilding: 6,
  lockerInitOcc: 0.4,
  timeSpecShare: 0.4,
  faceOnlyShare: 0.05,
  sameDayRequest: 0.5,
  notifyResponse: 0.5,
  optOutShare: 0.15,
  theftRate: 0.0008,
  damageRate: 0.001,
  misplaceRate: 0.001,
  cellMin: 0.35,
  durationMin: 22 * 60,
  seed: 20261219,
};

export const scenarios: Scenario[] = [
  {
    id: "city",
    name: "都市部のマンション街",
    description:
      "マンション 5 棟 (各 24 戸、宅配ボックスは 6 個ずつ、朝の時点で 4 割が埋まっている) と戸建て。共働き・単身が多い。置き配を認めているマンションは 4 割。1 日 150 個。置き配などを選んでいる世帯は 31%。",
    params: { ...base },
    left: "now",
    right: "standard",
  },
  {
    id: "suburb",
    name: "郊外の住宅地",
    description:
      "ほとんどが戸建てで、マンションは 1 棟だけ。昼に家にいる世帯が多く、家と家のあいだが少し遠い。1 日 110 個。",
    params: {
      ...base,
      buildings: 1,
      houseFill: 0.85,
      parcels: 110,
      awayShare: 0.28,
      cellMin: 0.5,
    },
    left: "now",
    right: "notify",
  },
  {
    id: "yearend",
    name: "年末の繁忙期",
    description:
      "都市部のマンション街に、お歳暮やセールの荷物が重なる 12 月。荷物は 1.4 倍の 210 個、冷蔵品など対面でしか渡せない荷物が 15%、宅配ボックスは朝から 6 割埋まっている。",
    params: {
      ...base,
      parcels: 210,
      faceOnlyShare: 0.15,
      lockerInitOcc: 0.6,
    },
    left: "now",
    right: "boxes",
  },
  {
    id: "rain",
    name: "雨の日の住宅地",
    description:
      "郊外の住宅地に一日じゅう雨が降る日。軒先の置き配が濡れて傷みやすく (戸建てで 1.5%)、車の移動も 2 割遅い。置き配を標準にした町と、配達前に通知する町を比べる。",
    params: {
      ...base,
      buildings: 1,
      houseFill: 0.85,
      parcels: 110,
      awayShare: 0.28,
      cellMin: 0.6,
      damageRate: 0.015,
    },
    left: "standard",
    right: "notify",
  },
];

export function getScenario(id: string): Scenario {
  return scenarios.find((s) => s.id === id) ?? scenarios[0];
}
