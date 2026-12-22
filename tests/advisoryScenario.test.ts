import test from "node:test";
import assert from "node:assert/strict";
import { compareAdvisoryScenario } from "../src/domain/advisoryScenario.ts";

test("compares month-by-month balances and $50 spending reductions", () => {
  const result = compareAdvisoryScenario({
    startingBalanceCents: 100000,
    baseline: Array.from({ length: 6 }, () => ({ incomeCents: 200000, spendingCents: 180000 })),
    adjustments: Array.from({ length: 6 }, () => ({ spendingDeltaCents: -5000 })),
  });
  assert.equal(result.hypothetical, true);
  assert.equal(result.horizonMonths, 6);
  assert.equal(result.final.baselineBalanceCents, 220000);
  assert.equal(result.final.scenarioBalanceCents, 250000);
  assert.equal(result.final.differenceCents, 30000);
  assert.deepEqual(result.points.map(p => p.differenceCents), [5000, 10000, 15000, 20000, 25000, 30000]);
});

test("unchanged scenario exactly matches baseline, including pennies", () => {
  const result = compareAdvisoryScenario({
    startingBalanceCents: 1,
    baseline: [{ incomeCents: 101, spendingCents: 100 }, { incomeCents: 0, spendingCents: 1 }],
  });
  assert.deepEqual(result.points.map(p => [p.baselineBalanceCents, p.scenarioBalanceCents]), [[2,2], [1,1]]);
  assert.equal(result.final.differenceCents, 0);
});

test("one-off cost changes only the selected month and persists in subsequent balances", () => {
  const result = compareAdvisoryScenario({
    startingBalanceCents: 100,
    baseline: Array.from({ length: 3 }, () => ({ incomeCents: 500, spendingCents: 500 })),
    adjustments: [{}, { spendingDeltaCents: 200 }],
  });
  assert.deepEqual(result.points.map(p => p.scenarioBalanceCents), [100, -100, -100]);
  assert.deepEqual(result.scenarioNegativeMonths, [2,3]);
  assert.deepEqual(result.baselineNegativeMonths, []);
});

test("handles income decrease and starting debt without hiding negative balances", () => {
  const result = compareAdvisoryScenario({
    startingBalanceCents: -250,
    baseline: [{incomeCents: 1000, spendingCents: 500}],
    adjustments: [{incomeDeltaCents: -600}],
  });
  assert.equal(result.final.baselineBalanceCents, 250);
  assert.equal(result.final.scenarioBalanceCents, -350);
  assert.deepEqual(result.scenarioNegativeMonths, [1]);
});

test("rejects unsupported horizons and impossible negative spending", () => {
  assert.throws(() => compareAdvisoryScenario({startingBalanceCents: 0, baseline: []}), RangeError);
  assert.throws(() => compareAdvisoryScenario({startingBalanceCents: 0, baseline: [{ incomeCents: 10, spendingCents: 10 }], adjustments: [{spendingDeltaCents: -11}]}), RangeError);
  assert.throws(() => compareAdvisoryScenario({startingBalanceCents: 0, baseline: [{ incomeCents: 10, spendingCents: 10 }], adjustments: [{}, {}]}), RangeError);
});

test("rejects fractional cents and unsafe projected balances", () => {
  assert.throws(() => compareAdvisoryScenario({startingBalanceCents: 0.01, baseline: [{ incomeCents: 0, spendingCents: 0 }]}), RangeError);
  assert.throws(() => compareAdvisoryScenario({startingBalanceCents: 1e12, baseline: [{ incomeCents: 1, spendingCents: 0 }]}), RangeError);
});

test("does not mutate the supplied assumptions", () => {
  const baseline = Object.freeze([Object.freeze({incomeCents: 100, spendingCents: 80})]);
  const adjustments = Object.freeze([Object.freeze({spendingDeltaCents: -10})]);
  compareAdvisoryScenario({startingBalanceCents: 10, baseline, adjustments});
  assert.deepEqual(baseline, [{incomeCents: 100, spendingCents: 80}]);
  assert.deepEqual(adjustments, [{spendingDeltaCents: -10}]);
});
