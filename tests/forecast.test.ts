import { test } from "node:test";
import assert from "node:assert/strict";
import { createBudget, emptyLedger, type Ledger } from "../src/domain/ledger";
import { financialForecast, offsetDate } from "../src/domain/forecast";
const now = new Date("2026-12-25T12:00:00Z");
function fixture(days: number, amount = 10): Ledger {
  const ledger = createBudget(
    { ...emptyLedger(), timeZone: "UTC" },
    "Cash",
    100,
    "cash",
  );
  ledger.transactions = Array.from({ length: days }, (_, i) => ({
    id: String(i),
    budget: "Cash",
    date: offsetDate("2026-12-25", i - days),
    amount,
    type: "profit",
    description: "",
    recurrence: "one-time",
  }));
  return ledger;
}
test("constant daily cash flow yields exact trend and independent walk-forward errors", () => {
  const f = financialForecast(fixture(90), 7, now);
  assert.equal(f.historyDays, 90);
  assert.equal(f.balanceCents, 100000);
  assert.equal(f.trendBalanceCents, 107000);
  assert.equal(f.metrics?.windows, 8);
  assert.equal(f.metrics?.maeCents, 0);
  assert.equal(f.metrics?.rmseCents, 0);
  assert.equal(f.metrics?.baselineMaeCents, 7000);
});
test("sparse data has no invented trend or accuracy", () => {
  const f = financialForecast(fixture(3), 30, now);
  assert.equal(f.historyDays, 3);
  assert.equal(f.trendBalanceCents, null);
  assert.equal(f.metrics, null);
});
test("future scheduled amounts and today's partial activity cannot leak into trend training", () => {
  const ledger = fixture(90);
  const prior = financialForecast(ledger, 7, now);
  ledger.transactions.push(
    {
      id: "today",
      budget: "Cash",
      date: "2026-12-25",
      amount: 100,
      type: "profit",
      description: "",
      recurrence: "one-time",
    },
    {
      id: "future",
      budget: "Cash",
      date: "2026-12-29",
      amount: 250,
      type: "expense",
      description: "",
      recurrence: "one-time",
    },
  );
  const f = financialForecast(ledger, 7, now);
  assert.equal(f.dailyTrendCents, prior.dailyTrendCents);
  assert.deepEqual(f.metrics, prior.metrics);
  assert.equal(f.recordedBalanceCents, f.balanceCents - 25000);
  assert.equal(f.trendBalanceCents, prior.trendBalanceCents! + 10000);
});
test("workspace timezone defines the day and forecast horizon", () => {
  const ledger = fixture(45);
  ledger.timeZone = "America/Chicago";
  const f = financialForecast(ledger, 7, new Date("2026-12-25T02:00:00Z"));
  assert.equal(f.asOf, "2026-12-24");
  assert.equal(f.through, "2026-12-31");
});
test("poor out-of-sample trend is not automatically labeled accurate", () => {
  const ledger = fixture(90);
  for (const t of ledger.transactions.slice(30)) t.type = "expense";
  const f = financialForecast(ledger, 30, now);
  assert.equal(f.validationWindows, 2);
  assert.equal(f.metrics, null);
});

test("mean trend can lose to no-change baseline on an alternating regime", () => {
  const ledger = fixture(180);
  for (const [i, t] of ledger.transactions.entries())
    t.type = Math.floor(i / 30) % 2 ? "expense" : "profit";
  const f = financialForecast(ledger, 30, now);
  assert.equal(f.metrics?.windows, 5);
  assert.equal(f.metrics?.maeCents, 60000);
  assert.equal(f.metrics?.baselineMaeCents, 30000);
});
