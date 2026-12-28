import type { Policy, SimParams } from "./model";

export interface Scenario {
  id: string;
  name: string;
  description: string;
  params: SimParams;
}

const base: SimParams = {
  hours: 36,
  snowPeak: 6,
  snowCenterH: 11,
  snowWidthH: 3.5,
  snowBackground: 0.5,
  actualScale: 1,
  snowNoise: 0.4,
  centerJitterH: 1.5,
  peakRate: 1100,
  truckShare: 0.15,
  unequippedShare: 0.06,
  detourH: 1.5,
  plowOpen: 3,
  plowClosed: 8,
  plowBlocked: 0.5,
  headClearH: 1.5,
  restartDepth: 12,
  digRate: 150,
  reopenDepth: 3,
  seed: 20261227,
};

export const scenarios: Scenario[] = [
  {
    id: "yearend",
    name: "年末の集中降雪",
    description:
      "帰省の車で昼は 1 時間 1,100 台が通る峠越えの区間 (片側 2 車線・20 km)。夜 11 時ごろをピークに、1 時間 6 cm の雪が数時間続くと予報されている。大型車は 15%、そのうち 6% はチェーンを持っていない。",
    params: base,
  },
  {
    id: "ordinary",
    name: "ふつうの大雪",
    description:
      "平日の区間。1 時間 700 台、大型車が 35%。雪は 1 時間 2.5 cm ほどが半日降り続く。除雪車がなんとか追いつける強さ。",
    params: { ...base, snowPeak: 2.5, snowWidthH: 5, snowCenterH: 14, peakRate: 700, truckShare: 0.35 },
  },
  {
    id: "miss",
    name: "予報ほど降らなかった",
    description:
      "年末の集中降雪と同じ予報 (ピーク 1 時間 6 cm) が出たが、雪雲の帯がそれて、実際に降ったのは予報の 4 割ほどだった日。",
    params: { ...base, actualScale: 0.4 },
  },
  {
    id: "trucks",
    name: "トラックが多い夜",
    description:
      "物流のトラックが半分を占める夜の区間 (昼は 1 時間 700 台)。午前 2 時ごろをピークに 1 時間 5 cm の雪。大型車の 8% はチェーンを持っていない。",
    params: { ...base, snowPeak: 5, snowCenterH: 14, peakRate: 700, truckShare: 0.5, unequippedShare: 0.08 },
  },
];

export function getScenario(id: string): Scenario {
  return scenarios.find((s) => s.id === id) ?? scenarios[0];
}

export interface PolicyOption {
  id: string;
  label: string;
  note: string;
  policy: Policy;
}

export const policyOptions: PolicyOption[] = [
  {
    id: "late",
    label: "立ち往生してから",
    note: "動けない車が出てから 3 時間後に入口を閉める。2020 年 12 月の関越道に近い対応",
    policy: { name: "立ち往生してから止める", reactiveDelayH: 3, preventiveTh: null, forecastLeadH: 0 },
  },
  {
    id: "quick",
    label: "立ち往生したらすぐ",
    note: "動けない車が出たら 15 分で入口を閉める。雪が降っている間は止めない",
    policy: { name: "立ち往生したらすぐ止める", reactiveDelayH: 0.25, preventiveTh: null, forecastLeadH: 0 },
  },
  {
    id: "p5",
    label: "予防的 5 cm/h",
    note: "1 時間に 5 cm 以上降っていたら、立ち往生の前に閉めて集中除雪する",
    policy: { name: "予防的に止める (5 cm/h)", reactiveDelayH: 0.25, preventiveTh: 5, forecastLeadH: 0 },
  },
  {
    id: "p3",
    label: "予防的 3 cm/h",
    note: "1 時間に 3 cm 以上降っていたら、立ち往生の前に閉めて集中除雪する",
    policy: { name: "予防的に止める (3 cm/h)", reactiveDelayH: 0.25, preventiveTh: 3, forecastLeadH: 0 },
  },
  {
    id: "f3",
    label: "予報で早めに",
    note: "6 時間先までの予報で 1 時間 3 cm 以上なら、降り出す前から閉める",
    policy: { name: "予報で早めに止める", reactiveDelayH: 0.25, preventiveTh: 3, forecastLeadH: 6 },
  },
];

export function getPolicyOption(id: string): PolicyOption {
  return policyOptions.find((p) => p.id === id) ?? policyOptions[0];
}
