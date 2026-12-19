import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregate, createSim, getStats, runToEnd } from "./model.ts";
import { getScenario } from "./scenarios.ts";

test("同じ seed なら結果が一致する (決定的)", () => {
  const p = getScenario("city").params;
  const a = getStats(runToEnd(createSim(p, "now")));
  const b = getStats(runToEnd(createSim(p, "now")));
  assert.deepEqual(a, b);
});

test("荷物は届くか翌日以降へ回るかのどちらか (消えない)", () => {
  for (const pol of ["now", "notify", "standard", "boxes", "all"] as const) {
    const s = runToEnd(createSim(getScenario("yearend").params, pol));
    const done = s.parcels.filter((p) => p.state === "done").length;
    const next = s.parcels.filter((p) => p.state === "nextDay").length;
    assert.equal(done, s.delivered);
    assert.equal(next, s.nextDay);
    assert.equal(done + next, s.parcels.length, pol);
  }
});

test("いまのままの再配達率は、国交省の調査 (都市部 9.0%) に近い", () => {
  const a = aggregate(getScenario("city").params, "now", 60);
  assert.ok(a.redeliveryRate > 0.07 && a.redeliveryRate < 0.12, `${a.redeliveryRate}`);
});

test("置き配を標準にすると再配達は減るが、置き配の事故は増える", () => {
  const p = getScenario("suburb").params;
  const now = aggregate(p, "now", 60);
  const std = aggregate(p, "standard", 60);
  assert.ok(std.redeliveryRate < now.redeliveryRate * 0.6);
  assert.ok(std.okihai > now.okihai * 3);
  assert.ok(std.workMin < now.workMin);
});

test("都市部では、全世帯が選んでも再配達は残る (置き配不可のマンションと満杯のボックス)", () => {
  const p = { ...getScenario("city").params, diverseShare: 1, aptOkihaiAllowed: 0 };
  const a = aggregate(p, "now", 40);
  assert.ok(a.redeliveryRate > 0.03, `${a.redeliveryRate}`);
  assert.ok(a.lockerFull > 1);
});

test("留守がちな世帯から選ぶほど、同じ利用率でも再配達は少ない", () => {
  const p = getScenario("suburb").params;
  const rand = aggregate({ ...p, selection: 0 }, "now", 60);
  const sel = aggregate({ ...p, selection: 1 }, "now", 60);
  assert.ok(sel.redeliveryRate < rand.redeliveryRate);
});
