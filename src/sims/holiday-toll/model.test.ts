import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregate, createSim, getPolicy, getStats, runToEnd, runQueue, tollFactor, HORIZON_MIN } from "./model.ts";
import { getScenario } from "./scenarios.ts";

const discount = getPolicy("discount");
const flat = getPolicy("flat");
const peak = getPolicy("peak");
const offpeak = getPolicy("offpeak");

test("同じ seed なら結果が一致する (決定的)", () => {
  const p = getScenario("2027").params;
  assert.deepEqual(getStats(runToEnd(createSim(p, flat))), getStats(runToEnd(createSim(p, flat))));
});

test("全部の車がボトルネックを通り抜け、台数は料金によらない", () => {
  const p = getScenario("2027").params;
  const a = getStats(runToEnd(createSim(p, discount)));
  const b = getStats(runToEnd(createSim(p, flat)));
  const total = a.dayCars.reduce((x, y) => x + y, 0);
  assert.equal(total, b.dayCars.reduce((x, y) => x + y, 0));
  assert.ok(Math.abs(a.passed - total) < 1, `${a.passed} vs ${total}`);
  assert.equal(a.queueKm, 0);
});

test("料金の倍率: 割引ありは 1/1〜1/3 だけ 3 割引、割引なしは一律", () => {
  assert.equal(tollFactor("discount", 2, 15), 0.7);
  assert.equal(tollFactor("discount", 3, 15), 1);
  for (let d = 0; d < 4; d++) assert.equal(tollFactor("flat", d, 15), 1);
  assert.equal(tollFactor("peak", 2, 15), 1.3);
  assert.equal(tollFactor("peak", 2, 22), 0.7);
  assert.equal(tollFactor("offpeak", 0, 15), 0.7);
});

test("通せる台数を超えなければ行列はできない", () => {
  const p = { ...getScenario("2027").params, capacityPerHour: 100000 };
  const s = runToEnd(createSim(p, flat));
  const st = getStats(s);
  assert.equal(st.maxQueueKm, 0);
  assert.equal(st.waitHours, 0);
});

test("容量低下があると、同じ到着でも待ちが長くなる", () => {
  const p = getScenario("2027").params;
  const s = createSim(p, flat);
  const sum = (d: Float64Array, a: Float64Array) => {
    let x = 0;
    for (let t = 0; t < HORIZON_MIN; t++) x += d[t] * a[t];
    return x;
  };
  const r0 = runQueue({ ...p, capacityDrop: 0 }, s.agents);
  const r1 = runQueue(p, s.agents);
  assert.ok(sum(r1.delay, r1.arrivals) > sum(r0.delay, r0.arrivals) * 1.1);
});

test("休日割引をやめても、待ちの減り方は 1 割ほどにとどまる。料金収入は 3 割以上増える", () => {
  const p = getScenario("2027").params;
  const a = aggregate(p, discount, 8);
  const b = aggregate(p, flat, 8);
  const cut = 1 - b.waitHours / a.waitHours;
  assert.ok(cut > 0 && cut < 0.12, `cut ${cut}`);
  assert.ok(b.revenueM > a.revenueM * 1.3);
  // 割引がない世界では、平日の 1/4 に帰る車が増える
  assert.ok(b.dayCars[3] > a.dayCars[3]);
});

test("混む時間に値段の差をつけると、待ちは 3 割以上減る", () => {
  const p = getScenario("2027").params;
  const b = aggregate(p, flat, 8);
  for (const pol of [peak, offpeak]) {
    const c = aggregate(p, pol, 8);
    assert.ok(c.waitHours < b.waitHours * 0.7, `${pol.id}: ${c.waitHours} vs ${b.waitHours}`);
  }
});

test("渋滞予測を見て動く人がいないと、渋滞はずっとひどくなる", () => {
  const p = getScenario("2027").params;
  const a = aggregate(p, flat, 4);
  const b = aggregate({ ...p, responsiveShare: 0 }, flat, 4);
  assert.ok(b.waitHours > a.waitHours * 1.5);
});

test("事故は予測に入らず、選び方は同じまま待ちだけ増える", () => {
  const a = createSim(getScenario("2027").params, flat);
  const b = createSim(getScenario("accident").params, flat);
  assert.deepEqual(
    a.agents.map((x) => x.choice),
    b.agents.map((x) => x.choice),
  );
  assert.ok(getStats(runToEnd(b)).waitHours > getStats(runToEnd(a)).waitHours);
});
