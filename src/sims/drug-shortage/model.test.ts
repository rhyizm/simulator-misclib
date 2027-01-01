import { test } from "node:test";
import assert from "node:assert/strict";
import { DEMAND, aggregate, createSim, getStats, runToEnd, step } from "./model.ts";
import { getScenario } from "./scenarios.ts";

test("同じ seed なら結果が一致する (決定的)", () => {
  const p = getScenario("now").params;
  const a = getStats(runToEnd(createSim(p, "current")));
  const b = getStats(runToEnd(createSim(p, "current")));
  assert.deepEqual(a, b);
});

test("薬局に届く量は注文を超えず、取り分の合計は 1", () => {
  const s = createSim(getScenario("scandal").params, "current");
  while (s.month < s.params.months) {
    step(s);
    s.drugs.forEach((dr, d) => {
      assert.ok(dr.supplied <= DEMAND + 1e-6);
      const alive = s.products.filter((p) => p.drug === d && p.state !== "gone" && p.state !== "entering");
      if (alive.length > 0) {
        const sum = alive.reduce((a, p) => a + p.share, 0);
        assert.ok(Math.abs(sum - 1) < 1e-6, `share sum ${sum}`);
      }
    });
  }
});

test("据え置きなら薬価は変わらず、2 年に 1 回なら奇数年度は改定しない", () => {
  const p = getScenario("now").params;
  const frozen = runToEnd(createSim(p, "frozen"));
  frozen.drugs.forEach((d) => assert.equal(d.price, d.price0));
  // 2027 年 4 月 (奇数年度) の改定は、2 年に 1 回ならない
  const bi = createSim(p, "biennial");
  step(bi);
  bi.drugs.forEach((d) => assert.equal(d.price, d.price0));
  const cur = createSim(p, "current");
  step(cur);
  assert.ok(cur.drugs.some((d) => d.price < d.price0));
});

test("大手の業務停止は指定した月に起き、その会社の品目は止まる", () => {
  const s = createSim(getScenario("scandal").params, "current");
  for (let i = 0; i < 6; i++) step(s);
  assert.ok(s.companyHalt.every((h) => h === 0) || s.haltEvents > 0);
  step(s);
  const c = s.companyHalt.findIndex((h) => h >= 17);
  assert.ok(c >= 0);
  const own = s.products.filter((p) => p.company === c && p.state !== "gone" && p.state !== "entering");
  const counts = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => s.products.filter((p) => p.company === k && p.state !== "gone" && p.state !== "entering").length);
  assert.equal(own.length, Math.max(...counts));
  assert.ok(own.every((p) => p.state === "halted" || p.state === "exiting"));
});

test("薬価を毎年下げるほど、撤退と品薄が増える", () => {
  const p = getScenario("now").params;
  const frozen = aggregate(p, "frozen", 30);
  const bi = aggregate(p, "biennial", 30);
  const cur = aggregate(p, "current", 30);
  assert.ok(frozen.exits < bi.exits && bi.exits < cur.exits);
  assert.ok(frozen.shortDrugMonths < cur.shortDrugMonths);
  assert.ok(cur.spend < frozen.spend);
});

test("不採算品再算定は、薬剤費をほとんど増やさずに品薄を減らす", () => {
  const p = getScenario("now").params;
  const cur = aggregate(p, "current", 30);
  const res = aggregate(p, "rescue", 30);
  assert.ok(res.shortDrugMonths < cur.shortDrugMonths * 0.6);
  assert.ok(res.spend < cur.spend * 1.05);
});

test("原価が上がり続けると、薬価を下げた世界のほうが薬剤費が高くつくことがある", () => {
  const p = getScenario("inflation").params;
  const frozen = aggregate(p, "frozen", 30);
  const cur = aggregate(p, "current", 30);
  assert.ok(cur.shortDrugMonths > frozen.shortDrugMonths);
  assert.ok(cur.spend > frozen.spend * 0.98);
});
