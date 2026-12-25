import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createBudget,
  emptyLedger,
  normalizeLedger,
  financialAccountSummaries,
  setFinancialAccount,
  transferBudgetFunds,
  removeBudget,
  removeBudgetTransfer,
  renameBudget,
  sourceAccountId,
  addTransactions,
  todayIn,
} from "../src/domain/ledger";
import { encodeStatementLineage } from "../src/domain/import-lineage";
import { spendingStatus } from "../src/domain/overspending";
import { monthlyCashflow } from "../src/domain/cashflow";
import type { Transaction } from "../src/types";
const now = new Date();
const day = todayIn("UTC", now);
const row = (
  id: string,
  budget: string,
  amount: number,
  type: Transaction["type"],
  date = day,
): Transaction => ({
  id,
  budget,
  amount,
  type,
  date,
  description: id,
  recurrence: "one-time",
  importKey: encodeStatementLineage({
    account: "QA Checking",
    batch: "test-batch",
    record: id === "income" ? 2 : 3,
    fingerprint: id,
  }),
});
const legacy = () =>
  normalizeLedger(
    {
      ...emptyLedger(),
      timeZone: "UTC",
      budgets: {
        Income: {
          id: "income",
          name: "Income",
          balance: 0,
          openingBalanceCents: 0,
          created: day,
        },
        Food: {
          id: "food",
          name: "Food",
          balance: 0,
          openingBalanceCents: 0,
          created: day,
        },
      },
      transactions: [
        row("income", "Income", 1000, "profit"),
        row("food", "Food", 80.25, "expense"),
        row("future", "Food", 12, "expense", "2099-01-01"),
      ],
    },
    now,
  );
test("legacy tagged statements become linked tracking categories without assuming bank balance", () => {
  const state = legacy();
  assert.equal(state.budgets.Food.mode, "tracking");
  assert.equal(state.budgets.Food.balance, -80.25);
  const [account] = financialAccountSummaries(state, now);
  assert.equal(account.id, sourceAccountId("QA Checking"));
  assert.equal(account.income, 100000);
  assert.equal(account.spending, 8025);
  assert.equal(account.net, 91975);
  assert.equal(account.estimatedBalance, undefined);
  assert.equal(state.transactions[2].status, "scheduled");
  assert.equal(
    spendingStatus(state, {}, now).flatMap((s) => s.alerts).length,
    0,
  );
  assert.ok(
    spendingStatus(state, { food: { limit: 50, reserve: 0 } }, now)
      .flatMap((s) => s.alerts)
      .some((a) => a.title === "Monthly limit exceeded"),
  );
});
test("account opening balances and manual links never inflate the budget total", () => {
  let state = setFinancialAccount(legacy(), "QA Checking", 200);
  assert.equal(
    financialAccountSummaries(state, now)[0].estimatedBalance,
    111975,
  );
  state = addTransactions(state, [
    {
      id: "manual",
      budget: "Food",
      type: "expense",
      amount: 9.01,
      date: day,
      description: "manual",
      recurrence: "one-time",
      accountId: sourceAccountId("QA Checking"),
    },
  ]);
  assert.equal(
    financialAccountSummaries(state, now)[0].estimatedBalance,
    111074,
  );
  assert.equal(
    Object.values(state.budgets).reduce(
      (n, b) => n + Math.round(b.balance * 100),
      0,
    ),
    91074,
  );
  assert.deepEqual(
    normalizeLedger(JSON.parse(JSON.stringify(state)), now),
    state,
  );
});
test("transfers preserve cash flow and account totals; survive rename and removal", () => {
  const state = legacy();
  const moved = transferBudgetFunds(state, "income", "food", 200, "move", now);
  assert.equal(moved.budgets.Income.balance, 800);
  assert.equal(moved.budgets.Food.balance, 119.75);
  assert.equal(moved.budgets.Food.mode, "funded");
  assert.deepEqual(moved.transactions, state.transactions);
  assert.deepEqual(
    monthlyCashflow(moved.transactions, moved.timeZone, now),
    monthlyCashflow(state.transactions, state.timeZone, now),
  );
  assert.deepEqual(
    financialAccountSummaries(moved, now),
    financialAccountSummaries(state, now),
  );
  assert.throws(
    () => transferBudgetFunds(state, "food", "income", 1, "bad", now),
    /Not enough/,
  );
  assert.throws(
    () => transferBudgetFunds(state, "income", "income", 1, "bad", now),
    /different/,
  );
  assert.throws(
    () => transferBudgetFunds(state, "income", "food", 1001, "bad", now),
    /Not enough/,
  );
  assert.throws(() => removeBudget(moved, "Income"), /transfers/);
  const renamed = renameBudget(moved, "Food", "Groceries");
  assert.equal(renamed.budgets.Groceries.balance, 119.75);
  assert.equal(
    removeBudgetTransfer(renamed, "move").budgets.Groceries.balance,
    -80.25,
  );
});
test("explicitly funded zero-balance budgets keep their overdraft alert", () => {
  const state = addTransactions(
    createBudget({ ...emptyLedger(), timeZone: "UTC" }, "Food", 0, "food"),
    [row("food", "Food", 80.25, "expense")],
  );
  assert.equal(state.budgets.Food.mode, "funded");
  assert.ok(
    spendingStatus(state, {}, now)[0].alerts.some(
      (a) => a.title === "Budget balance below zero",
    ),
  );
});
test("malformed account references and foreign-budget transfers are rejected", () => {
  const state = legacy();
  assert.throws(
    () =>
      normalizeLedger(
        {
          ...state,
          transactions: state.transactions.map((t) => ({
            ...t,
            accountId: "bad",
          })),
        },
        now,
      ),
    /mismatch/,
  );
  assert.throws(
    () =>
      normalizeLedger(
        {
          ...state,
          transfers: [
            {
              id: "bad",
              fromBudgetId: "missing",
              toBudgetId: "food",
              amountCents: 10,
              date: day,
            },
          ],
        },
        now,
      ),
    /Invalid budget transfer/,
  );
});
