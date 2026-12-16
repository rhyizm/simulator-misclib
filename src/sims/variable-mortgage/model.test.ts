import { test } from "node:test";
import assert from "node:assert/strict";
import { POLICIES, aggregate, annuity, createSim, getStats, runToEnd, TERM_MONTHS } from "./model.ts";
import { getScenario } from "./scenarios.ts";

test("元利均等の返済額: 金利 0 なら元本 ÷ 回数、金利があれば利息のぶん高い", () => {
  assert.equal(annuity(4200, 0, 420), 10);
  const p = annuity(4000, 1, TERM_MONTHS);
  assert.ok(p > 11.2 && p < 11.4, `${p}`);
});

test("同じ seed なら結果が一致する (決定的)", () => {
  const p = getScenario("gradual").params;
  const a = getStats(runToEnd(createSim(p, POLICIES.rule)));
  const b = getStats(runToEnd(createSim(p, POLICIES.rule)));
  assert.deepEqual(a, b);
});

test("ルールが違っても、世帯と金利の道筋は同じ (共通の乱数)", () => {
  const p = getScenario("inflation").params;
  const a = createSim(p, POLICIES.rule);
  const b = createSim(p, POLICIES.semi);
  assert.deepEqual(a.policyRate, b.policyRate);
  assert.deepEqual(
    a.households.map((h) => [h.principal, h.startM, h.income[10]]),
    b.households.map((h) => [h.principal, h.startM, h.income[10]]),
  );
});

test("半年ごとに見直す方式では、未払利息も最終回の一括返済も出ない", () => {
  const st = getStats(runToEnd(createSim(getScenario("inflation").params, POLICIES.semi)));
  assert.equal(st.everUnpaidShare, 0);
  assert.equal(st.balloonShare, 0);
});

test("4% まで上がると、5 年ルールの世界では未払利息が出る。ただし最終回までには見直しで追いつく", () => {
  const st = getStats(runToEnd(createSim(getScenario("inflation").params, POLICIES.rule)));
  assert.ok(st.everUnpaidShare > 0.05, `unpaid ${st.everUnpaidShare}`);
  assert.ok(st.balloonShare < 0.05, `balloon ${st.balloonShare}`);
});

test("4% まで上がると、2027 年に固定へ逃げた世界がいちばん利息が少ない", () => {
  const p = getScenario("inflation").params;
  const fixed = aggregate(p, POLICIES.fixed, 10);
  const semi = aggregate(p, POLICIES.semi, 10);
  const rule = aggregate(p, POLICIES.rule, 10);
  assert.ok(fixed.costAvg < semi.costAvg && semi.costAvg < rule.costAvg);
});

test("5 年ルールは、目先の返済負担率 35% 超を減らすが、完済までの利息は増える", () => {
  const p = getScenario("gradual").params;
  const rule = aggregate(p, POLICIES.rule, 10);
  const semi = aggregate(p, POLICIES.semi, 10);
  assert.ok(rule.everOver35Share < semi.everOver35Share, `${rule.everOver35Share} vs ${semi.everOver35Share}`);
  assert.ok(rule.costAvg > semi.costAvg, `${rule.costAvg} vs ${semi.costAvg}`);
});

test("1.5% で止まれば、どちらのルールでも未払利息はほぼ出ない", () => {
  const p = getScenario("stay").params;
  const rule = aggregate(p, POLICIES.rule, 10);
  assert.ok(rule.everUnpaidShare < 0.01, `${rule.everUnpaidShare}`);
});

test("上がって下がる道筋では、固定へ借り換えた世界のほうが利息が多い", () => {
  const p = getScenario("updown").params;
  const fixed = aggregate(p, POLICIES.fixed, 10);
  const semi = aggregate(p, POLICIES.semi, 10);
  assert.ok(fixed.costAvg > semi.costAvg);
});
