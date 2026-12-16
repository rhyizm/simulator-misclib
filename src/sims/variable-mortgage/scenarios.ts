import type { PolicyId, SimParams } from "./model";

export interface Scenario {
  id: string;
  name: string;
  description: string;
  params: SimParams;
}

const base: SimParams = {
  seed: 20261218,
  path: [1.5],
  pathNoise: 0.15,
  wageGrowth: 0.02,
  loanMultiple: 7,
  fixedRate: 2.6,
  refiCost: 0.02,
};

export const scenarios: Scenario[] = [
  {
    id: "stay",
    name: "1.5% で止まる",
    description:
      "12 月の会合で政策金利が 1.5% になり、そこで打ち止め。変動金利の適用金利は 2027 年春に 0.25% 上がったあと、ほぼ動かない。",
    params: { ...base, path: [1.5] },
  },
  {
    id: "gradual",
    name: "半年に 0.25% ずつ 2.5% まで",
    description:
      "2027 年から半年に 1 回、0.25% ずつ利上げが続き、2028 年 7 月に 2.5% に届いてそこで止まる。いまより 1% 高い世界。",
    params: { ...base, path: [1.75, 2.0, 2.25, 2.5] },
  },
  {
    id: "inflation",
    name: "物価高で 4% まで",
    description:
      "物価高が収まらず、半年に 0.5% ずつ上げて 2029 年 1 月に 4% に。1990 年代初めの日本 (政策金利 6%) よりは低いが、変動で借りた人には未知の水準。",
    params: { ...base, path: [2.0, 2.5, 3.0, 3.5, 4.0], fixedRate: 2.8 },
  },
  {
    id: "updown",
    name: "上がって、下がる",
    description:
      "2028 年に 2% まで上がったあと、景気が冷えて 2030 年から利下げ。2031 年には 0.5% に戻る。固定に逃げた人がいちばん悔しい道筋。",
    params: { ...base, path: [1.75, 2.0, 2.0, 2.0, 1.5, 1.0, 0.75, 0.5] },
  },
];

export function getScenario(id: string): Scenario {
  return scenarios.find((s) => s.id === id) ?? scenarios[0];
}

export const POLICY_OPTIONS: PolicyId[] = ["rule", "semi", "fixed"];

export const POLICY_NOTE: Record<PolicyId, string> = {
  rule: "メガバンクなど多くの銀行の方式。金利が上がっても返済額は 5 年間そのまま、上げるときも前の 1.25 倍まで",
  semi: "一部のネット銀行などの方式。金利が変わるたびに、残りの期間で返し終わる額に計算し直す",
  fixed: "2027 年 1 月に全員が固定金利へ借り換える。諸費用は残高の 2%、未払利息も新しいローンに入れる",
};
