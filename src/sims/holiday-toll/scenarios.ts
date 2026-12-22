import type { SimParams } from "./model";

export interface Scenario {
  id: string;
  name: string;
  description: string;
  params: SimParams;
}

const base: SimParams = {
  baseToll: 8000,
  totalCars: 125000,
  carsPerAgent: 20,
  dayShare: [0.12, 0.34, 0.44, 0.1],
  prefHourMean: 14,
  prefHourSd: 2.6,
  dayCost: 6000,
  earlyCostPerHour: 700,
  lateCostPerHour: 1000,
  valueOfTime: 2500,
  jan4Flex: 0.15,
  responsiveShare: 0.6,
  tasteScale: 600,
  capacityPerHour: 3000,
  capacityDrop: 0.1,
  incident: null,
  seed: 20261225,
};

export const scenarios: Scenario[] = [
  {
    id: "2027",
    name: "今年の U ターン",
    description:
      "帰省先から都市へ戻る上り線の 1 か所のボトルネック (片側 2 車線、1 時間に約 3,000 台)。1/1〜1/4 の 4 日間に約 12.5 万台が通る。仕事始めは 1/4 (月) で、8 割の人が 1/2 か 1/3 の昼過ぎに帰りたい。",
    params: base,
  },
  {
    id: "accident",
    name: "1/3 の 15 時に事故",
    description:
      "今年の U ターンと同じ世帯・同じ料金で、1/3 の 15:00〜16:00 にボトルネックの先で事故が起き、1 車線がふさがる。その 1 時間は通せる台数が半分になる。事故は予測できないので、選び方には効かない。",
    params: { ...base, incident: { fromMin: 2 * 1440 + 15 * 60, toMin: 2 * 1440 + 16 * 60, factor: 0.5 } },
  },
  {
    id: "flex",
    name: "休みを延ばせる人が多い",
    description:
      "在宅勤務や休暇の取りやすさが広がり、1/4 にも帰れる人が 15% から 45% に増え、帰る日をずらす負担も 6,000 円から 3,500 円に下がった世の中。",
    params: { ...base, jan4Flex: 0.45, dayCost: 3500 },
  },
];

export function getScenario(id: string): Scenario {
  return scenarios.find((s) => s.id === id) ?? scenarios[0];
}
