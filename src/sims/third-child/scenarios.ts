import type { Policy, SimParams } from "./model";

export interface Scenario {
  id: string;
  name: string;
  description: string;
  params: SimParams;
  /** 左右に並べて比べる 2 つの方針 (初期値) */
  policies: [PolicyId, PolicyId];
}

export type PolicyId = "none" | "lump3" | "topup3" | "young3" | "all";

export const POLICIES: Record<PolicyId, Policy> = {
  none: { name: "いまの児童手当のまま", kind: "none" },
  lump3: { name: "第 3 子以降に 1,000 万円", kind: "lump3" },
  topup3: { name: "児童手当を第 3 子 1,000 万円まで", kind: "topup3" },
  young3: { name: "親が若いほど上乗せ", kind: "young3" },
  all: { name: "同じ予算を第 1 子から全員に", kind: "all" },
};

export const POLICY_IDS: PolicyId[] = ["none", "lump3", "topup3", "young3", "all"];

const base: SimParams = {
  women: 400,
  quantum: 0.1,
  tempo: 0.3,
  marriage: 1,
  seed: 20261210,
};

export const scenarios: Scenario[] = [
  {
    id: "normal",
    name: "ふつうの反応",
    description:
      "1,000 万円を示されると、「子どもは 2 人まで」と決めていた夫婦の 10% が 3 人目を考え直す。3 人目を予定していた夫婦は、少し早めに産む。",
    params: base,
    policies: ["none", "lump3"],
  },
  {
    id: "timing",
    name: "早めるだけ",
    description:
      "考えを変える夫婦は 2% しかおらず、もともと 3 人目を予定していた夫婦が大きく前倒しする。数年は出生が増えて見えるが、そのあと減る。",
    params: { ...base, quantum: 0.02, tempo: 1 },
    policies: ["none", "lump3"],
  },
  {
    id: "spread",
    name: "第 3 子だけか、全員か",
    description:
      "同じ予算を、第 3 子以降にまとめて渡すか、第 1 子から全員に少しずつ渡すか。お金の届く人数と、増える子どもの数を比べる。",
    params: base,
    policies: ["lump3", "all"],
  },
  {
    id: "marriage",
    name: "結婚が減り続ける",
    description:
      "結婚の起こりやすさがいまの 7 割に下がる (生涯未婚が 4 割ほど)。第 3 子の 1,000 万円は、2 人目まで産んだ夫婦にしか届かない。",
    params: { ...base, marriage: 0.7 },
    policies: ["none", "lump3"],
  },
];

export function getScenario(id: string): Scenario {
  return scenarios.find((s) => s.id === id) ?? scenarios[0];
}
