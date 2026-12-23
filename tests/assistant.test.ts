import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assistantContext,
  localAnswer,
  createAssistantModel,
} from "../server/assistant";
import {
  addTransactions,
  createBudget,
  emptyLedger,
  normalizeLedger,
} from "../src/domain/ledger";
import type { Transaction } from "../src/types";

const now = new Date("2026-12-23T12:00:00Z");
const tx = (
  id: string,
  date: string,
  type: Transaction["type"],
  amount: number,
): Transaction => ({
  id,
  date,
  type,
  amount,
  budget: "Food",
  description: "PRIVATE MERCHANT",
  recurrence: "one-time",
});
const fixture = () => {
  const ledger = createBudget(
    { ...emptyLedger(), timeZone: "UTC" },
    "Food",
    500,
    "food",
  );
  ledger.transactions = [
    tx("a", "2026-12-22", "profit", 250),
    tx("b", "2026-12-23", "expense", 105),
    tx("c", "2026-11-28", "expense", 10),
    tx("d", "2026-12-24", "expense", 50),
    tx("e", "2027-03-01", "expense", 100),
  ];
  ledger.budgets.Food.targetBalance = 1000;
  return normalizeLedger(ledger, now);
};
test("assistant facts reconcile posted money, compare full previous month and separate scheduled entries", () => {
  const f = assistantContext(fixture(), now);
  assert.equal(f.balanceCents, 63500);
  assert.equal(f.incomeCents, 25000);
  assert.equal(f.spendingCents, 10500);
  assert.equal(f.netCents, 14500);
  assert.equal(f.previousSpendingCents, 1000);
  assert.equal(f.scheduledSpendingCents, 5000);
  assert.equal(f.scheduledBalanceCents, 58500);
  assert.match(localAnswer("where did my spending go?", f), /Food: \$105.00/);
  assert.match(localAnswer("compare last month", f), /all of last month/);
  assert.match(localAnswer("savings goal", f), /\$365.00 remaining/);
  assert.match(localAnswer("forecast", f), /not a prediction/);
  assert.match(localAnswer("what if I spend $20?", f), /What-If Calculator/);
  assert.ok(!JSON.stringify(f).includes("PRIVATE MERCHANT"));
});
test("empty ledger never invents transactions or goals", () => {
  const f = assistantContext({ ...emptyLedger(), timeZone: "UTC" }, now);
  assert.equal(f.balanceCents, 0);
  assert.match(localAnswer("savings goals", f), /No savings goals/);
  assert.match(localAnswer("spending", f), /No expenses recorded/);
});
test("optional model does not start without both configuration values; sends minimized aggregate context", async () => {
  assert.equal(createAssistantModel({ OPENAI_API_KEY: "test" }), undefined);
  let calls = 0;
  const fakeFetch: typeof fetch = async (url, opts) => {
    calls++;
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(
      (opts?.headers as Record<string, string>).Authorization,
      "Bearer test-key",
    );
    const body = JSON.parse(String(opts?.body));
    assert.equal(body.store, false);
    assert.equal(body.model, "test-model");
    assert.ok(!body.input.includes("PRIVATE MERCHANT"));
    assert.equal(JSON.parse(body.input).facts.balanceCents, 63500);
    assert.equal(body.max_output_tokens, 700);
    return new Response(
      JSON.stringify({
        status: "completed",
        output: [
          {
            type: "message",
            content: [{ type: "output_text", text: "Test response" }],
          },
        ],
      }),
    );
  };
  const provider = createAssistantModel(
    { OPENAI_API_KEY: "test-key", OPENAI_MODEL: "test-model" },
    fakeFetch,
  )!;
  assert.equal(
    await provider({
      question: "Summary?",
      previousQuestions: [],
      facts: assistantContext(fixture(), now),
    }),
    "Test response",
  );
  assert.equal(calls, 1);
});

test("income-versus-spending starter answers the question using posted monthly cash flow", () => {
  const q = "Am I spending more than I earn this month?";
  const f = assistantContext(fixture(), now);
  const positive = localAnswer(q, f);
  assert.match(positive, /No.*\$145.00/);
  assert.match(
    positive,
    /recorded income is \$250.00 and spending is \$105.00/,
  );
  assert.match(
    localAnswer(q, {
      ...f,
      incomeCents: 10000,
      spendingCents: 10500,
      netCents: -500,
    }),
    /Yes.*\$5.00/,
  );
  assert.match(
    localAnswer(q, {
      ...f,
      incomeCents: 10000,
      spendingCents: 10000,
      netCents: 0,
    }),
    /are equal/,
  );
  assert.match(
    localAnswer(
      q,
      assistantContext({ ...emptyLedger(), timeZone: "UTC" }, now),
    ),
    /not enough activity/,
  );
});

test("plain-language balance question uses recorded balance", () => {
  assert.equal(
    localAnswer(
      "How much money do I currently have?",
      assistantContext(fixture(), now),
    ),
    "You have $635.00 recorded across 1 budget.",
  );
});
