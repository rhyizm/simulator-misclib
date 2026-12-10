import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregate, createSim, fecundity, getStats, runToEnd } from "./model.ts";
import { POLICIES, getScenario } from "./scenarios.ts";

const params = getScenario("normal").params;

test("同じ seed なら結果が一致する (決定的)", () => {
  const a = getStats(runToEnd(createSim(params, POLICIES.lump3)));
  const b = getStats(runToEnd(createSim(params, POLICIES.lump3)));
  assert.deepEqual(a, b);
});

test("いまの制度のままなら、影と本人はまったく同じ", () => {
  const s = getStats(runToEnd(createSim(params, POLICIES.none)));
  assert.equal(s.extra, 0);
  assert.equal(s.cost, 0);
  assert.equal(s.births, s.baseBirths);
});

test("いまの制度の世界は、出生動向基本調査に近い (未婚 2〜3 割、夫婦の子は 1.8〜2.0 人)", () => {
  const s = runToEnd(createSim(params, POLICIES.none));
  const married = s.women.filter((w) => Number.isFinite(w.marryAge));
  const unmarried = 1 - married.length / s.women.length;
  assert.ok(unmarried > 0.2 && unmarried < 0.35, `${unmarried}`);
  const cf = married.reduce((a, w) => a + s.base[w.id].children, 0) / married.length;
  assert.ok(cf > 1.75 && cf < 2.0, `${cf}`);
});

test("授かりやすさは 32 歳まで 1、44 歳で 0", () => {
  assert.equal(fecundity(30), 1);
  assert.equal(fecundity(44), 0);
  assert.ok(fecundity(38) > 0 && fecundity(38) < 1);
});

test("第 3 子以降に 1,000 万円: 子は増えるが、払うお金の大半はもともと生まれていた子へ", () => {
  const a = aggregate(params, POLICIES.lump3, 20);
  assert.ok(a.extra > 0);
  assert.ok(a.paidAnyway / a.paidBirths > 0.6, `${a.paidAnyway / a.paidBirths}`);
  assert.ok(a.costPerExtra > 3000, `${a.costPerExtra}`);
});

test("考えを変える人がいなければ、増える子はわずか (早めるだけ)", () => {
  const a = aggregate({ ...params, quantum: 0, tempo: 1 }, POLICIES.lump3, 20);
  const b = aggregate(params, POLICIES.lump3, 20);
  assert.ok(a.extra < b.extra / 2, `${a.extra} vs ${b.extra}`);
  assert.ok(a.thirdAge < a.baseThirdAge, "第 3 子が早く生まれる");
});

test("同じ予算を全員に: 費用は揃い、受け取らない人は減る", () => {
  const lump = getStats(runToEnd(createSim(params, POLICIES.lump3)));
  const all = getStats(runToEnd(createSim(params, POLICIES.all)));
  assert.ok(Math.abs(all.cost / lump.cost - 1) < 0.05, `${all.cost} vs ${lump.cost}`);
  assert.ok(all.noPay < lump.noPay);
});
