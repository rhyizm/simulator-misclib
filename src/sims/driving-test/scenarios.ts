import type { Policy, Rules, SimParams } from "./model";

export interface Scenario {
  id: string;
  name: string;
  description: string;
  params: SimParams;
  /** 左右に並べて比べる 2 つの方針 (初期値) */
  policies: [PolicyId, PolicyId];
}

export type PolicyId = "old" | "new" | "cap2" | "stopOnly" | "supportCar";

/** 2027 年 5 月までの試験 */
export const OLD_RULES: Rules = { stopBig: 20, check: 0, pedalTask: false };
/** 2027 年 6 月からの試験: 方向変換を追加、安全不確認 -10、一時不停止 (大) -40 */
export const NEW_RULES: Rules = { stopBig: 40, check: 10, pedalTask: true };

/** 方向変換を足すと 1 回の試験は 2 割ほど長くなると置く (3 課題すべてを足すと 1.5 倍、という検証から) */
const NEW_DURATION = 1.2;

export const POLICIES: Record<PolicyId, Policy> = {
  old: { name: "いまの試験", rules: OLD_RULES, maxAttempts: Infinity, supportCar: false, duration: 1 },
  new: { name: "新しい試験 (2027 年 6 月〜)", rules: NEW_RULES, maxAttempts: Infinity, supportCar: false, duration: NEW_DURATION },
  cap2: { name: "新しい試験 + 受検は 2 回まで", rules: NEW_RULES, maxAttempts: 2, supportCar: false, duration: NEW_DURATION },
  stopOnly: {
    name: "いまの試験 + 一時不停止 (大) を -40 に",
    rules: { ...OLD_RULES, stopBig: 40 },
    maxAttempts: Infinity,
    supportCar: false,
    duration: 1,
  },
  supportCar: {
    name: "新しい試験 + 落ちたらサポカー限定",
    rules: NEW_RULES,
    maxAttempts: Infinity,
    supportCar: true,
    duration: NEW_DURATION,
  },
};

export const POLICY_IDS: PolicyId[] = ["old", "new", "cap2", "stopOnly", "supportCar"];

const base: SimParams = {
  drivers: 1000,
  ageMix: [0.45, 0.35, 0.2],
  declineMean: [0.24, 0.32, 0.42],
  // 警察庁の追跡調査で、合格者の 2 年間の人身事故は 10 万人あたり 1,457 / 1,284 / 2,086 件
  baseRisk: [0.0073, 0.0064, 0.0104],
  visible: 0.35,
  passMark: 70,
  rural: 0.4,
  supportCarCut: 0.4,
  seed: 20261116,
};

export const scenarios: Scenario[] = [
  {
    id: "now",
    name: "違反歴のある 75 歳以上",
    description:
      "いまの対象者。信号無視や一時不停止などの違反歴がある 75 歳以上の 1,000 人。2 年間の人身事故は、違反歴のない同年代 (10 万人あたり約 500 件) の 3 倍近い。",
    params: base,
    policies: ["old", "new"],
  },
  {
    id: "rural",
    name: "車がないと暮らせない町",
    description:
      "85 歳以上が 3 割を超え、8 割の人がバスも鉄道も遠い地域に住む町。免許を失うことが、そのまま通院や買い物の足を失うことになる。",
    params: { ...base, ageMix: [0.35, 0.33, 0.32], rural: 0.8, seed: 20261117 },
    policies: ["new", "supportCar"],
  },
  {
    id: "everyone",
    name: "75 歳以上を全員にする",
    description:
      "検討会で出た「違反歴がなくても一定の年齢なら対象に」を試す。衰えも事故も少ない人たちが多く混じると、落ちる人のうち本当に危ない人の割合はどうなるか。",
    params: {
      ...base,
      declineMean: [0.2, 0.27, 0.36],
      baseRisk: [0.0016, 0.0028, 0.004],
      seed: 20261118,
    },
    policies: ["old", "new"],
  },
];

export function getScenario(id: string): Scenario {
  return scenarios.find((s) => s.id === id) ?? scenarios[0];
}
