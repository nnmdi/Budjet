import assert from "node:assert/strict";
import { test } from "node:test";
import {
  scenarioAnswer,
  recommendationAnswer,
} from "../server/assistant-scenarios";
import { assistantContext } from "../server/assistant";
import {
  createBudget,
  emptyLedger,
  normalizeLedger,
  type Ledger,
} from "../src/domain/ledger";

const now = new Date("2026-12-23T12:00:00Z");
function fixture(): Ledger {
  let ledger = createBudget(
    { ...emptyLedger(), timeZone: "UTC" },
    "Savings",
    500,
    "save",
  );
  ledger = createBudget(ledger, "Living", 1000, "living");
  ledger.budgets.Savings.targetBalance = 2000;
  ledger.transactions = [
    {
      id: "p",
      budget: "Living",
      date: "2026-12-20",
      type: "expense",
      amount: 100,
      description: "Posted",
      recurrence: "one-time",
    },
    {
      id: "s",
      budget: "Living",
      date: "2026-12-30",
      type: "profit",
      amount: 600,
      description: "Scheduled",
      recurrence: "one-time",
    },
    {
      id: "rent",
      budget: "Living",
      date: "2027-01-01",
      type: "expense",
      amount: 300,
      description: "Scheduled rent",
      recurrence: "one-time",
    },
    {
      id: "later",
      budget: "Savings",
      date: "2027-03-01",
      type: "profit",
      amount: 20,
      description: "Scheduled later",
      recurrence: "one-time",
    },
  ];
  ledger.bills = [
    {
      id: "b",
      budget: "Living",
      name: "Rent",
      amount: 300,
      type: "expense",
      icon: "rent",
      frequency: "Monthly",
      dueDate: "2027-01-01",
      anchorDate: "2027-01-01",
    },
    {
      id: "c",
      budget: "Living",
      name: "Subscription",
      amount: 9.99,
      type: "expense",
      icon: "subscription",
      frequency: "Monthly",
      dueDate: "2026-12-31",
      anchorDate: "2026-12-31",
    },
    {
      id: "d",
      name: "Overdue",
      amount: 20,
      type: "expense",
      icon: "rent",
      frequency: "Monthly",
      dueDate: "2026-12-01",
      anchorDate: "2026-12-01",
    },
  ];
  return normalizeLedger(ledger, now);
}
const ask = (q: string, h: string[] = [], ledger = fixture()) =>
  scenarioAnswer(q, h, ledger, now);
const projection = (q: string, h: string[] = [], ledger = fixture()) => {
  const result = ask(q, h, ledger);
  assert.equal(result?.kind, "projection", result?.answer);
  assert.ok(result?.projection);
  return result.projection;
};

test("paycheck savings scenario asks for frequency, payday and savings scope, remembers follow-ups", () => {
  const q = "If I save $150 every paycheck, how much will I have by August?";
  assert.match(ask(q)!.answer, /next payday/i);
  const next = "Biweekly starting 2026-12-30";
  assert.match(ask(next, [q])!.answer, /existing budget/i);
  const p = projection('use "Savings"', [q, next]);
  assert.equal(p.through, "2027-08-01");
  assert.equal(p.occurrences, 16);
  assert.equal(p.openingCents, 50000);
  assert.equal(p.scheduledIncomeCents, 2000);
  assert.equal(p.alternatives[0].projectedCents, 292000);
  assert.equal(p.goalCents, 200000);
  assert.match(p.assumptions.join(" "), /not new total wealth/);
  const revised = projection("$200 instead", [q, next, 'use "Savings"']);
  assert.equal(revised.alternatives[0].projectedCents, 372000);
});
test("savings contributions in a separate goal start from zero and do not count unrelated income or expenses", () => {
  const p = projection(
    "Compare saving $150 vs $200 weekly starting today by 2027-01-06, new savings",
  );
  assert.equal(p.occurrences, 3);
  assert.equal(p.openingCents, 0);
  assert.equal(p.baselineCents, 0);
  assert.deepEqual(
    p.alternatives.map((a) => a.projectedCents),
    [45000, 60000],
  );
  assert.match(
    p.assumptions.join(" "),
    /no existing ledger income or bills included/i,
  );
});
test("scheduled income, future expenses, recurring occurrences and matched duplicates reconcile in cents", () => {
  const ledger = fixture();
  const before = structuredClone(ledger);
  const p = projection("What if I spend $100 by 2027-02-01?", [], ledger);
  assert.equal(p.openingCents, 140000);
  assert.equal(p.scheduledIncomeCents, 60000);
  assert.equal(p.scheduledExpenseCents, 30000);
  assert.equal(p.recurringExpenseCents, 31998);
  assert.equal(p.matchedOccurrences, 1);
  assert.equal(p.overdueBills, 1);
  assert.equal(p.baselineCents, 138002);
  assert.equal(p.alternatives[0].projectedCents, 128002);
  assert.deepEqual(ledger, before);
});
test("named budget isolates the scope and excludes other budgets and unassigned bills", () => {
  const p = projection('What if I spend $100 from "Savings" by 2027-02-01?');
  assert.equal(p.scope, "Savings");
  assert.equal(p.baselineCents, 50000);
  assert.equal(p.alternatives[0].projectedCents, 40000);
  assert.equal(p.unassignedBills, 1);
});
test("monthly contributions clamp at month end without drift; future projected date is inclusive", () => {
  const p = projection(
    "Save $0.10 monthly starting 2027-01-31 by 2027-03-31, starting with $12.34",
  );
  assert.equal(p.occurrences, 3);
  assert.equal(p.alternatives[0].projectedCents, 1264);
});
test("one-time expense and relative horizon never confuse opening balance with income", () => {
  const p = projection("Can I afford $200?");
  assert.equal(p.through, "2026-12-23");
  assert.equal(p.alternatives[0].projectedCents, 120000);
  assert.equal(
    projection("What if I spend $100 next week?").through,
    "2026-12-30",
  );
  assert.equal(
    projection("If I receive $100 on 2027-01-10").firstOccurrence,
    "2027-01-10",
  );
});
test("unclear or unsupported inputs ask rather than invent a calculation", () => {
  for (const q of [
    "If I save $150 every paycheck by August?",
    "What if I spend $100 and save $200?",
    "What if I spend $100 with 5% interest?",
    "What if I spend $1.234?",
    "What if I spend $100 by 2027-02-30?",
    "What if I spend $100 by August 15?",
    "If I earn $100 every 3 weeks by August?",
    'What if I spend $100 from "Unknown"?',
    "What if I spend $100 by 2030-01-01?",
    "What if I spend $100k?",
    "What if I earn $100 weekly starting 2026-12-22 by August?",
  ])
    assert.equal(ask(q)?.kind, "clarification", q);
});
test("scenario memory resets upon an unrelated question and cannot change action silently", () => {
  const q = "Save $100 weekly starting today by 2027-01-06, new savings";
  assert.equal(ask("$200 instead", [q, "Summarize my finances"]), undefined);
  assert.equal(ask("What if I spend $200 instead", [q])?.kind, "clarification");
  assert.equal(
    projection("Spend $50", [q]).alternatives[0].projectedCents,
    135000,
  );
});
test("recommendations identify largest actual spending budget, distinguish posted net, and use a goal gap", () => {
  const a = recommendationAnswer(
    "What spending habits should I improve?",
    assistantContext(fixture(), now),
  )!;
  assert.match(a, /Living.*\$100.00/);
  assert.match(a, /not necessarily discretionary/);
  assert.match(a, /Savings.*\$1,500.00/);
  assert.match(
    recommendationAnswer(
      "recommend",
      assistantContext({ ...emptyLedger(), timeZone: "UTC" }, now),
    )!,
    /no posted spending/i,
  );
});

test("a payday-frequency reply is not mistaken for a new income scenario", () => {
  const q = "If I save $150 every paycheck, how much will I have by August?";
  const future = "I get paid biweekly";
  assert.match(ask(future, [q])!.answer, /existing budget/i);
  assert.match(ask("new savings", [q, future])!.answer, /first contribution/i);
  assert.equal(
    projection("my next payday is 2026-12-30", [q, future, "new savings"])
      .alternatives[0].projectedCents,
    240000,
  );
});
