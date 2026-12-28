import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregate, createSim, getStats, runToEnd, stuckHazardPerKm } from "./model.ts";
import { getPolicyOption, getScenario } from "./scenarios.ts";

const late = getPolicyOption("late").policy;
const quick = getPolicyOption("quick").policy;
const p5 = getPolicyOption("p5").policy;
const p3 = getPolicyOption("p3").policy;
const f3 = getPolicyOption("f3").policy;

test("同じ seed なら結果が一致する (決定的)", () => {
  const p = getScenario("yearend").params;
  assert.deepEqual(getStats(runToEnd(createSim(p, late))), getStats(runToEnd(createSim(p, late))));
});

test("左右の世界で、雪と車は同じ", () => {
  const p = getScenario("yearend").params;
  const a = createSim(p, late);
  const b = createSim(p, p3);
  assert.deepEqual(a.snowActual, b.snowActual);
  assert.equal(a.vehicles.length, b.vehicles.length);
  assert.deepEqual(
    a.vehicles.slice(0, 50).map((v) => [v.tArrive, v.kind, v.resist]),
    b.vehicles.slice(0, 50).map((v) => [v.tArrive, v.kind, v.resist]),
  );
});

test("車は消えない: 着いた車 = 通り抜けた + 迂回 + まだ区間の中", () => {
  const p = getScenario("trucks").params;
  for (const pol of [late, p3]) {
    const s = runToEnd(createSim(p, pol));
    const st = getStats(s);
    assert.equal(st.arrived, st.passed + st.diverted + s.moving.length + s.queue.length);
  }
});

test("路面の雪が深いほど動けなくなりやすく、チェーンのない大型車がいちばん弱い", () => {
  assert.equal(stuckHazardPerKm(2, "truckWeak"), 0);
  assert.ok(stuckHazardPerKm(15, "truckWeak") > stuckHazardPerKm(8, "truckWeak") * 5);
  assert.ok(stuckHazardPerKm(10, "truckWeak") > stuckHazardPerKm(10, "truck") * 10);
  assert.ok(stuckHazardPerKm(10, "truck") > stuckHazardPerKm(10, "car"));
});

test("年末の集中降雪: 止めないと大規模な立ち往生になり、予防的に止めるとほぼ起きない", () => {
  const p = getScenario("yearend").params;
  const a = aggregate(p, late, 15);
  const b = aggregate(p, p3, 15);
  assert.ok(a.blockDayShare > 0.5, `late ${a.blockDayShare}`);
  assert.ok(a.trapped12h > 200, `late 12h ${a.trapped12h}`);
  assert.ok(b.trappedTotal < 20, `p3 ${b.trappedTotal}`);
  assert.ok(b.totalDelayHours < a.totalDelayHours / 2);
});

test("立ち往生してから止めると、予防的に止めるより通行止めが長くなる", () => {
  const p = getScenario("yearend").params;
  const a = aggregate(p, quick, 15);
  const b = aggregate(p, p5, 15);
  assert.ok(a.closedHours > b.closedHours * 1.5, `${a.closedHours} vs ${b.closedHours}`);
});

test("予報が外れた日は、予報で早めに止めるルールだけが大きく損をする", () => {
  const p = getScenario("miss").params;
  const a = aggregate(p, late, 10);
  const b = aggregate(p, f3, 10);
  assert.equal(a.blockages, 0);
  assert.ok(b.closedHours > 8);
  assert.ok(b.totalDelayHours > a.totalDelayHours * 10);
});

test("除雪が追いつかないほど、立ち往生は起きやすくなる", () => {
  const p = getScenario("trucks").params;
  const a = aggregate({ ...p, plowOpen: 4 }, late, 10);
  const b = aggregate({ ...p, plowOpen: 2 }, late, 10);
  assert.ok(b.trappedHours > a.trappedHours);
});
