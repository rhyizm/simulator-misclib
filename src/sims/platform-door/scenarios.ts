import type { Policy, SimParams } from "./model";

/** 一般的なホームドアが防ぐ確率 (model.ts の DOOR_EFF と同じ) */
const DOOR_EFF = 0.95;

export type PolicyId = "busy" | "record" | "cheap" | "value" | "line" | "light" | "none";

export interface Scenario {
  id: string;
  name: string;
  description: string;
  params: SimParams;
  /** 左右に並べて比べる 2 つの方針 (初期値) */
  policies: [PolicyId, PolicyId];
}

const door = { costScale: 1, eff: DOOR_EFF, maintScale: 1 };

export const POLICIES: Record<PolicyId, Policy> = {
  busy: { ...door, name: "利用者の多い駅から", order: "busy" },
  record: { ...door, name: "事故の多かった駅から", order: "record" },
  cheap: { ...door, name: "安く付く番線から", order: "cheap" },
  value: { ...door, name: "危なさ ÷ 費用の順", order: "value" },
  line: { ...door, name: "路線ごとにまとめて", order: "line", costScale: 0.8 },
  light: { name: "簡易型で広く", order: "busy", costScale: 0.35, eff: 0.8, maintScale: 0.5 },
  none: { ...door, name: "これ以上付けない", order: "none" },
};

export const POLICY_IDS: PolicyId[] = ["busy", "record", "cheap", "value", "line", "light", "none"];

export function describePolicy(id: PolicyId): string {
  switch (id) {
    case "busy":
      return "1 日の乗降人員が多い駅から順に付ける。国の「10 万人以上の駅を優先」をそのまま広げたやり方";
    case "record":
      return "過去 5 年に転落や接触事故が多く記録された駅から付ける。事故の少ない年に当たった駅は後回しになる";
    case "cheap":
      return "1 番線あたりの費用が安い番線から付ける。同じお金で付く番線の数 (整備率) がいちばん伸びる";
    case "value":
      return "人の多さに、ホームの狭さ・曲がり・通過列車・繁華街を掛けた「見込みの危なさ」を費用で割り、大きい順に付ける";
    case "line":
      return "残りの利用者が多い路線から、都心側の駅から 1 本ずつ仕上げる。車両や工事をまとめられるので 2 割安い";
    case "light":
      return "昇降バーなどの簡易型を、利用者の多い駅から付ける。費用は 35%、維持費は半分だが、防げるのは 8 割";
    case "none":
      return "比べるための基準。いまあるドアだけで 20 年を過ごす";
  }
}

const metro: SimParams = {
  years: 20,
  startYear: 2027,
  network: { kinds: ["subway", "commuter", "long", "commuter", "subway", "commuter", "long", "commuter"], hubPax: 40, decay: 6, floorPax: 1.2, stationsPerLine: 26 },
  contactsPerYear: 40,
  fallsPerYear: 600,
  attacksPerYear: 0.6,
  displacement: 0.7,
  budget: 70,
  maintPerTrack: 0.05,
  initial: "metro",
  seed: 5,
};

export const scenarios: Scenario[] = [
  {
    id: "metro",
    name: "大都市の鉄道網",
    description:
      "8 路線・約 180 駅の都市。地下鉄はすべて付け終わり、通勤線の大きな駅もほぼ終わっている。残っているのは中距離線 (15 両編成で扉の位置がばらばら、費用は 2 倍超) と、通勤線の小さな駅。予算は年 70 億円で、ここから維持費も払う。",
    params: metro,
    policies: ["busy", "value"],
  },
  {
    id: "local",
    name: "地方の都市",
    description:
      "5 路線の地方都市。いちばん大きな駅でも 1 日 12 万人で、ドアはターミナルの半分にしかない。予算は年 15 億円。全国の整備率 13% を押し下げているのは、こうした利用者の少ない駅が多い網。",
    params: {
      ...metro,
      network: { kinds: ["commuter", "commuter", "long", "commuter", "commuter"], hubPax: 12, decay: 3, floorPax: 0.4, stationsPerLine: 20 },
      contactsPerYear: 10,
      fallsPerYear: 120,
      attacksPerYear: 0.1,
      budget: 15,
      initial: "local",
      seed: 9,
    },
    policies: ["busy", "light"],
  },
  {
    id: "attack",
    name: "ドアのない駅が狙われたら",
    description:
      "大都市の鉄道網で、突き落としが年 3 件起きる世界。狙う人の 7 割は、ドアのある駅に来てもドアのない駅を選び直す (詳細設定で変えられる)。2026 年 11 月の馬喰町駅の事件では、容疑者が「ホームドアのない駅を狙った」と話している。",
    params: { ...metro, attacksPerYear: 3, seed: 13 },
    policies: ["busy", "line"],
  },
];

export function getScenario(id: string): Scenario {
  return scenarios.find((s) => s.id === id) ?? scenarios[0];
}
