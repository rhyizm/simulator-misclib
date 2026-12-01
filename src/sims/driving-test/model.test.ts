import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregatePair, createSim, getStats, makeDrivers, runToEnd, scoreAttempt, type AttemptDraws } from "./model.ts";
import { NEW_RULES, OLD_RULES, POLICIES, getScenario } from "./scenarios.ts";

const clean: AttemptDraws = {
  day: 1,
  stop: 0.99,
  turn: [0.99, 0.99],
  step: 0.99,
  speed: 0.99,
  signal: 0.99,
  misc: [0.99, 0.99],
  check: [0.99, 0.99, 0.99],
  pedal: 0.99,
};

test("同じ seed なら結果が一致する (決定的)", () => {
  const p = getScenario("now").params;
  const a = getStats(runToEnd(createSim(p, POLICIES.new)));
  const b = getStats(runToEnd(createSim(p, POLICIES.new)));
  assert.deepEqual(a, b);
});

test("一時不停止 (大) は、いまの試験では -20、新しい試験では -40 で、それだけで不合格になる", () => {
  const probs = makeDrivers(getScenario("now").params)[0].p;
  const d = { ...clean, stop: 0 };
  assert.equal(scoreAttempt(probs, d, OLD_RULES).score, 80);
  assert.equal(scoreAttempt(probs, d, NEW_RULES).score, 60);
  assert.equal(scoreAttempt(probs, clean, NEW_RULES).score, 100);
});

test("いまの試験は 1 回あたり 9 割以上が受かり、対象者の 9 割ほどが合格する (警察庁: 93%、88%)", () => {
  const [old] = aggregatePair(getScenario("now").params, POLICIES.old, POLICIES.new, 20);
  assert.ok(old.stats.perAttemptPass > 0.9 && old.stats.perAttemptPass < 0.97, `${old.stats.perAttemptPass}`);
  assert.ok(old.stats.passed > 860 && old.stats.passed < 930, `${old.stats.passed}`);
  // 合格者の事故は、違反歴のない人 (10 万人あたり 500 件) の 2〜4 倍
  assert.ok(old.stats.passerPer100k > 1000 && old.stats.passerPer100k < 2000, `${old.stats.passerPer100k}`);
});

test("新しい試験は落ちる人を増やすが、合格者の事故率はほとんど変わらない", () => {
  const [old, neu] = aggregatePair(getScenario("now").params, POLICIES.old, POLICIES.new, 30);
  assert.ok(neu.stats.lost > old.stats.lost * 3, `${old.stats.lost} -> ${neu.stats.lost}`);
  assert.ok(neu.stats.prevented > old.stats.prevented * 3);
  assert.ok(neu.stats.passerPer100k > old.stats.passerPer100k * 0.85);
  // どちらも、事故 1 件を止めるのに数十人が免許を失う
  for (const s of [old.stats, neu.stats]) assert.ok(s.lostPerPrevented > 25 && s.lostPerPrevented < 80, `${s.lostPerPrevented}`);
});

test("受検の回数に上限をつけると、免許を失う人も止める事故も増える", () => {
  const [neu, cap] = aggregatePair(getScenario("now").params, POLICIES.new, POLICIES.cap2, 20);
  assert.ok(cap.stats.lost > neu.stats.lost);
  assert.ok(cap.stats.prevented > neu.stats.prevented);
});

test("サポカー限定にすると、免許を失う人はいなくなり、止める事故は 4 割になる", () => {
  const [neu, sc] = aggregatePair(getScenario("now").params, POLICIES.new, POLICIES.supportCar, 20);
  assert.equal(sc.stats.lost, 0);
  assert.ok(Math.abs(sc.stats.limited - neu.stats.lost) < 1e-9);
  assert.ok(Math.abs(sc.stats.prevented / neu.stats.prevented - 0.4) < 1e-9);
});

test("対象を 75 歳以上の全員に広げると、落ちる人の半分近くは違反歴のない人の平均より安全", () => {
  const [, neu] = aggregatePair(getScenario("everyone").params, POLICIES.old, POLICIES.new, 20);
  const [, now] = aggregatePair(getScenario("now").params, POLICIES.old, POLICIES.new, 20);
  assert.ok(neu.stats.safeLostShare > 0.35, `${neu.stats.safeLostShare}`);
  assert.ok(neu.stats.lostPerPrevented > now.stats.lostPerPrevented * 2);
});
