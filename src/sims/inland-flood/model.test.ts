import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregate, computeFlood, createSim, depthAt, getStats, getTown, runToEnd } from "./model.ts";
import { getScenario } from "./scenarios.ts";

test("同じ seed なら結果が一致する (決定的)", () => {
  const p = getScenario("burst").params;
  const a = getStats(runToEnd(createSim(p, "evacLate")));
  const b = getStats(runToEnd(createSim(p, "evacLate")));
  assert.deepEqual(a, b);
});

test("水は窪地とアンダーパスにたまり、高台の小学校の前は浅い", () => {
  const town = getTown();
  const f = computeFlood(getScenario("burst").params.flood);
  const t = 120;
  assert.ok(depthAt(f, town.hollow, t) > 0.6, `窪地 ${depthAt(f, town.hollow, t)}`);
  assert.ok(depthAt(f, town.underpass[2], t) > 1.5);
  assert.ok(depthAt(f, town.shelter, t) < 0.3);
});

test("雨が下水道の能力を超えなければ水はたまらない", () => {
  const p = getScenario("burst").params.flood;
  const f = computeFlood({ ...p, drainCap: 130 });
  const town = getTown();
  for (let t = 0; t <= p.durationMin; t += 30) assert.equal(depthAt(f, town.hollow, t), 0);
});

test("1 時間 100 mm の夕立では、とどまる避難が全員避難より危険が小さい", () => {
  const p = getScenario("burst").params;
  const late = aggregate(p, "evacLate", 8);
  const stay = aggregate(p, "stay", 8);
  const inPlace = aggregate(p, "inPlace", 8);
  assert.ok(inPlace.risk < late.risk * 0.3, `${inPlace.risk} vs ${late.risk}`);
  assert.ok(inPlace.risk < stay.risk);
  // 全員避難では危険が家の中から道の上へ移る
  assert.ok(late.riskHome < stay.riskHome * 0.2);
  assert.ok(late.riskWalk + late.riskCar > stay.riskWalk + stay.riskCar + 1);
});

test("内水のあとに川があふれると、とどまる避難より早めの避難のほうが安全", () => {
  const p = getScenario("river").params;
  const inPlace = aggregate(p, "inPlace", 6);
  const early = aggregate(p, "evacEarly", 6);
  assert.ok(early.risk < inPlace.risk * 0.5, `${early.risk} vs ${inPlace.risk}`);
  assert.ok(inPlace.trappedHome > 0);
});

test("アンダーパスを通行止めにすると、車の危険がほぼ消える", () => {
  const p = getScenario("burst").params;
  const open = aggregate(p, "evacLate", 8);
  const closed = aggregate({ ...p, closeUnderpass: true }, "evacLate", 8);
  assert.ok(closed.riskCar < open.riskCar * 0.2, `${closed.riskCar} vs ${open.riskCar}`);
});

test("人は消えない: 住民の世帯は家・移動中・到着のどれか", () => {
  const s = runToEnd(createSim(getScenario("band").params, "evacEarly"));
  const residents = s.agents.filter((a) => a.house);
  assert.equal(residents.length, getTown().houses.length);
  for (const a of residents) assert.ok(["home", "moving", "arrived", "stuck", "gaveUp"].includes(a.state));
});
