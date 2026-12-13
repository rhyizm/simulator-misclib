import { test } from "node:test";
import assert from "node:assert/strict";
import { aggregatePair, buildQueue, createSim, drawWorld, getStats, runToEnd } from "./model.ts";
import { POLICIES, getScenario } from "./scenarios.ts";

test("同じ seed なら結果が一致する (決定的)", () => {
  const p = getScenario("metro").params;
  const a = getStats(runToEnd(createSim(p, POLICIES.value)));
  const b = getStats(runToEnd(createSim(p, POLICIES.value)));
  assert.deepEqual(a, b);
});

test("ドアを付けないと整備率は変わらず、維持費だけかかる", () => {
  const p = getScenario("metro").params;
  const s0 = createSim(p, POLICIES.none);
  const before = getStats(s0).coverTracks;
  const st = getStats(runToEnd(s0));
  assert.equal(st.coverTracks, before);
  assert.equal(st.spentInstall, 0);
  assert.ok(st.spentMaint > 0);
});

test("どの順番でも、まだドアのない番線を 1 回ずつ並べる", () => {
  const p = getScenario("metro").params;
  const w = drawWorld(p);
  const todo = w.initial.filter((v) => !v).length;
  for (const id of ["busy", "record", "cheap", "value", "line"] as const) {
    const q = buildQueue(w, POLICIES[id]);
    assert.equal(q.length, todo, id);
    assert.equal(new Set(q).size, todo, id);
    assert.ok(q.every((u) => !w.initial[u]), id);
  }
});

test("安い番線から付けると整備率は伸びるが、事故死は利用者順より減らない", () => {
  const p = getScenario("metro").params;
  const [busy, cheap] = aggregatePair(p, [POLICIES.busy, POLICIES.cheap], 20);
  assert.ok(cheap.coverTracks10 > busy.coverTracks10 + 10, `${cheap.coverTracks10} vs ${busy.coverTracks10}`);
  assert.ok(cheap.deathsExp10 > busy.deathsExp10 * 0.95, `${cheap.deathsExp10} vs ${busy.deathsExp10}`);
});

test("危なさ ÷ 費用の順は、利用者順より事故死を減らす", () => {
  const p = getScenario("metro").params;
  const [busy, value] = aggregatePair(p, [POLICIES.busy, POLICIES.value], 20);
  assert.ok(value.stats.deathsExp < busy.stats.deathsExp * 0.85, `${value.stats.deathsExp} vs ${busy.stats.deathsExp}`);
});

test("予算の少ない地方の網では、簡易型で広く付けるほうが多くを守る", () => {
  const p = getScenario("local").params;
  const [busy, light] = aggregatePair(p, [POLICIES.busy, POLICIES.light], 20);
  assert.ok(light.stats.savedExp > busy.stats.savedExp * 1.3, `${light.stats.savedExp} vs ${busy.stats.savedExp}`);
});

test("ドアのない駅を選び直す人が多いと、途中まで付けても突き落としはあまり減らない", () => {
  const base = getScenario("attack").params;
  const [noneHi, busyHi] = aggregatePair({ ...base, displacement: 1 }, [POLICIES.none, POLICIES.busy], 20);
  const [noneLo, busyLo] = aggregatePair({ ...base, displacement: 0 }, [POLICIES.none, POLICIES.busy], 20);
  assert.ok(busyHi.stats.attacks > noneHi.stats.attacks * 0.85, `${busyHi.stats.attacks} vs ${noneHi.stats.attacks}`);
  assert.ok(busyLo.stats.attacks < noneLo.stats.attacks * 0.6, `${busyLo.stats.attacks} vs ${noneLo.stats.attacks}`);
});
