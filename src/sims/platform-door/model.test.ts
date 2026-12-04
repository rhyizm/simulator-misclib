import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregate, buildNetwork, comparePolicies, createSim, getStats, runToEnd } from "./model.ts";
import { getScenario } from "./scenarios.ts";

const city = getScenario("city").params;

test("同じ seed なら結果が一致する (決定的)", () => {
  const a = getStats(runToEnd(createSim(city, "risk")));
  const b = getStats(runToEnd(createSim(city, "risk")));
  assert.deepEqual(a, b);
});

test("方針が違っても路線網と起きうる出来事は同じ", () => {
  const a = createSim(city, "riders");
  const b = createSim(city, "cheap");
  assert.deepEqual(
    a.platforms.map((p) => p.cost),
    b.platforms.map((p) => p.cost),
  );
  assert.equal(a.incidents.length, b.incidents.length);
});

test("最初は大きい駅にだけホームドアがある", () => {
  const net = buildNetwork(city);
  const done = net.filter((p) => p.doorAt < 0);
  assert.ok(done.length > 0 && done.length < net.length / 4);
  assert.ok(done.every((p) => p.riders * 2 >= city.startEquippedAbove * 0.85));
});

test("予算を超えて使わない", () => {
  for (const id of ["riders", "cheap", "record", "risk", "mixed"] as const) {
    const st = getStats(runToEnd(createSim(city, id)));
    assert.ok(st.spent <= city.budget * city.years + 1e-9, `${id}: ${st.spent}`);
  }
});

test("何もしないより、どの方針でも死亡は減る", () => {
  const rows = comparePolicies(city, 10);
  for (const r of rows) assert.ok(r.saved > 0, `${r.id}: ${r.saved}`);
});

test("安い順は番線の数がいちばん多いが、防げる命は危なさ順より少ない", () => {
  const rows = comparePolicies(city, 10);
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.ok(by.cheap.doors >= Math.max(...rows.map((r) => r.doors)) - 1e-9);
  assert.ok(by.risk.saved > by.cheap.saved * 1.2);
  assert.ok(by.risk.saved > by.riders.saved * 1.2);
});

test("順番を変えるのは、予算を倍にするのと同じくらい効く", () => {
  const risk = aggregate(city, "risk", 20);
  const ridersDouble = aggregate({ ...city, budget: city.budget * 2 }, "riders", 20);
  assert.ok(Math.abs(risk.expDeathsTotal - ridersDouble.expDeathsTotal) < ridersDouble.expDeathsTotal * 0.25,
    `${risk.expDeathsTotal} vs ${ridersDouble.expDeathsTotal}`);
});
