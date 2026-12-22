import test from "node:test";
import assert from "node:assert/strict";
import type { Budget, Transaction } from "../src/types.ts";
import { recordedBaseline, projectRecordedScenario } from "../src/domain/advisoryHistory.ts";

const budgets: Record<string, Budget> = { Cash: { name: "Cash", balance: 1000, created: "2026-08-01" } };
const now = new Date("2026-12-22T15:56:00Z");
const tx = (date: string, type: Transaction["type"], amount: number, extra: Partial<Transaction> = {}): Transaction => ({
  id: date + type, date, type, amount, budget: "Cash", description: "", recurrence: "", status: "posted", ...extra,
});
const history = ["09", "10", "11"].flatMap(m => [
  tx(`2026-${m}-01`, "profit", 2000),
  tx(`2026-${m}-11`, "expense", 1800),
]);

test("uses only recorded income and spending in three prior calendar months", () => {
  const baseline = recordedBaseline(budgets, [
    ...history,
    tx("2026-12-01", "profit", 9999), tx("2026-08-31", "expense", 9999),
    tx("2026-11-13", "expense", 9999, { status: "scheduled" }),
    tx("2026-10-25", "profit", 9999, { budget: "Unknown" }),
  ], "America/Chicago", now);
  assert.equal(baseline.ready, true);
  if (!baseline.ready) throw new Error("Expected baseline");
  assert.equal(baseline.startingBalanceCents, 100000);
  assert.equal(baseline.incomeCents, 200000);
  assert.equal(baseline.spendingCents, 180000);
  assert.deepEqual(baseline.months.map(m => m.month), ["2026-09","2026-10","2026-11"]);
});

test("does not fabricate a baseline with missing or income-only months", () => {
  assert.equal(recordedBaseline(budgets, history.slice(0, 4), "America/Chicago", now).ready, false);
  assert.equal(recordedBaseline(budgets, history.filter(t => t.type === "profit"), "America/Chicago", now).ready, false);
  assert.equal(recordedBaseline({}, [], "America/Chicago", now).ready, false);
});

test("uses ledger timezone when determining complete calendar months", () => {
  const boundary = new Date("2026-12-01T02:00:00Z");
  assert.deepEqual(recordedBaseline(budgets, [], "America/Chicago", boundary).months.map(m => m.month), ["2026-08","2026-09","2026-10"]);
  assert.deepEqual(recordedBaseline(budgets, [], "UTC", boundary).months.map(m => m.month), ["2026-09","2026-10","2026-11"]);
});

test("compares six monthly spending reductions versus a one-time cost", () => {
  const baseline = recordedBaseline(budgets, history, "America/Chicago", now);
  if (!baseline.ready) throw new Error("Expected baseline");
  const monthly = projectRecordedScenario(baseline, 6, 5000, "reduce-spending", "monthly");
  const oneOff = projectRecordedScenario(baseline, 6, 5000, "increase-spending", "once");
  assert.equal(monthly.final.differenceCents, 30000);
  assert.equal(monthly.final.baselineBalanceCents, 220000);
  assert.equal(monthly.final.scenarioBalanceCents, 250000);
  assert.equal(oneOff.final.differenceCents, -5000);
  assert.deepEqual(oneOff.points.map(p => p.differenceCents), [-5000,-5000,-5000,-5000,-5000,-5000]);
});

test("rejects impossible spending reductions, invalid horizon and negative adjustments", () => {
  const baseline = recordedBaseline(budgets, history, "America/Chicago", now);
  if (!baseline.ready) throw new Error("Expected baseline");
  assert.throws(() => projectRecordedScenario(baseline, 6, 180001, "reduce-spending", "monthly"), RangeError);
  assert.throws(() => projectRecordedScenario(baseline, 37, 1, "increase-income", "monthly"), RangeError);
  assert.throws(() => projectRecordedScenario(baseline, 6, -1, "increase-income", "monthly"), RangeError);
});
