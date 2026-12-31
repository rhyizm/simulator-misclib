import { test } from "node:test";
import assert from "node:assert/strict";
import { createSim, getStats, runToEnd, step, testSd } from "./model.ts";
import { getScenario } from "./scenarios.ts";

test("同じ seed なら結果が一致する (決定的)", () => {
  const p = getScenario("weaker").params;
  const a = getStats(runToEnd(createSim(p, "test")));
  const b = getStats(runToEnd(createSim(p, "test")));
  assert.deepEqual(a, b);
});

test("見つかるまでは、検査の方法が違っても同じ生コンが出荷される", () => {
  const p = { ...getScenario("same").params, whistle: 0 };
  const a = createSim(p, "test");
  const b = createSim(p, "test50");
  for (let d = 0; d < 200; d++) {
    step(a);
    step(b);
    if (a.detectedDay !== null || b.detectedDay !== null) break;
    assert.equal(a.shippedM3, b.shippedM3);
    assert.equal(a.fraudM3, b.fraudM3);
  }
});

test("試験の回数は 150 m³ に 1 回以上、打設日ごとに 1 回以上", () => {
  const s = runToEnd(createSim(getScenario("same").params, "test"));
  assert.ok(s.tests >= s.shippedM3 / 150);
  const s50 = runToEnd(createSim(getScenario("same").params, "test50"));
  assert.ok(s50.tests > s.tests * 1.5);
});

test("不正がなければ、ふつうの生コンはほとんど不合格にならない", () => {
  const p = { ...getScenario("same").params, fraudDayRate: 0 };
  const s = runToEnd(createSim(p, "test"));
  assert.equal(s.fraudM3, 0);
  assert.equal(s.detectedDay, null);
  assert.ok(s.fails <= 5, `fails=${s.fails}`);
  assert.equal(s.fails, s.falseFails);
});

test("見つかった日から不正は止まる", () => {
  const p = getScenario("much").params;
  const s = createSim(p, "auto");
  while (s.detectedDay === null && s.day < s.days) step(s);
  assert.notEqual(s.detectedDay, null);
  const m3 = s.fraudM3;
  runToEnd(s);
  assert.equal(s.fraudM3, m3);
});

test("強度が大きく下がる不正は、強度試験だけでも 1 年以内に見つかる", () => {
  const p = { ...getScenario("much").params, whistle: 0, fraudShift: -8 };
  const s = createSim(p, "test");
  while (s.detectedDay === null && s.day < 250) step(s);
  assert.equal(s.detectedBy, "test");
});

test("試験 1 回のばらつきは 2〜2.5 N/mm² 程度", () => {
  const sd = testSd(getScenario("same").params);
  assert.ok(sd > 2 && sd < 2.5, `sd=${sd}`);
});
