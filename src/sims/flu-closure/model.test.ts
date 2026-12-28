import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregate, createSim, dayKindOf, getStats, isClosed, runToEnd, step } from "./model.ts";
import { getScenario } from "./scenarios.ts";

test("同じ seed なら結果が一致する (決定的)", () => {
  const p = getScenario("autumn").params;
  const a = getStats(runToEnd(createSim(p, "standard")));
  const b = getStats(runToEnd(createSim(p, "standard")));
  assert.deepEqual(a, b);
});

test("土日と祝日は学校が休み", () => {
  const p = getScenario("autumn").params; // 2026-10-19 は月曜日
  assert.equal(dayKindOf(p, 0), "school");
  assert.equal(dayKindOf(p, 5), "weekend");
  assert.equal(dayKindOf(p, 6), "weekend");
  assert.equal(dayKindOf(p, 15), "holiday"); // 11/3 文化の日
});

test("子どもは増えも減りもせず、かかった数は累計と一致する", () => {
  const s = runToEnd(createSim(getScenario("strong").params, "grade"));
  assert.equal(s.children.length, 540);
  const ever = s.children.filter((c) => c.phase !== "S").length;
  assert.equal(ever, s.infectedTotal);
  assert.equal(s.infSchool + s.infOutside + s.infImport, s.infectedTotal);
});

test("閉鎖しない方針では、クラスは一度も閉じない", () => {
  const s = runToEnd(createSim(getScenario("strong").params, "none"));
  assert.equal(s.closureEvents, 0);
  assert.equal(s.closedPersonDays, 0);
});

test("閉鎖は決めた翌日から、決めた日数だけ続く", () => {
  const p = { ...getScenario("strong").params, customThreshold: 0.1, customDays: 4 };
  const s = createSim(p, "custom");
  while (s.closureEvents === 0 && s.day < p.days) step(s);
  const c = s.closedFrom.findIndex((d) => d > 0);
  assert.ok(c >= 0);
  const from = s.closedFrom[c];
  assert.equal(from, s.day);
  assert.ok(!isClosed(s, c, from - 1));
  assert.ok(isClosed(s, c, from + 3));
  assert.ok(!isClosed(s, c, from + 4));
});

test("早く閉じるほど感染は減るが、閉鎖で休む日はそれ以上に増える", () => {
  const p = getScenario("autumn").params;
  const none = aggregate(p, "none", 30);
  const std = aggregate(p, "standard", 30);
  const early = aggregate(p, "early", 30);
  assert.ok(std.infectedTotal <= none.infectedTotal);
  assert.ok(early.infectedTotal < std.infectedTotal);
  assert.ok(early.closedDaysPerChild > std.closedDaysPerChild * 3);
  // 欠席と閉鎖の合計は、閉鎖しないときより増える
  assert.ok(early.missedDaysPerChild > none.missedDaysPerChild);
});

test("閉鎖中に外で会うほど、閉鎖の効き目は薄れる", () => {
  const base = getScenario("autumn").params;
  const none = aggregate(base, "none", 30).infectedTotal;
  const home = aggregate({ ...base, closedMix: 0 }, "early", 30).infectedTotal;
  const play = aggregate({ ...base, closedMix: 1 }, "early", 30).infectedTotal;
  assert.ok(home < play, `${home} vs ${play}`);
  assert.ok(none - play < (none - home) * 0.8);
});

test("冬休みは学校全体の閉鎖と同じように流行を抑える", () => {
  const p = getScenario("winter").params;
  const withBreak = aggregate(p, "none", 30);
  const noBreak = aggregate({ ...p, holidays: [] }, "none", 30);
  assert.ok(withBreak.infectedTotal < noBreak.infectedTotal);
});
