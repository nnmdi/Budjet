import React from "react";
import test from "node:test";
import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import AdvisoryScenarioPanel from "../src/components/AdvisoryScenarioPanel";
import type { Budget, Transaction } from "../src/types";

test("forecast panel avoids fabricated data when no history exists", () => {
  const markup = renderToStaticMarkup(<AdvisoryScenarioPanel budgets={{}} transactions={[]} timeZone="UTC" />);
  assert.match(markup, /Not enough recorded history/);
  assert.doesNotMatch(markup, /Projected scenario/);
  assert.doesNotMatch(markup, /role="img"/);
});

test("forecast panel renders comparison chart, cash-flow bars and exact monthly values", () => {
  const date = new Date();
  const transactions: Transaction[] = [];
  for (let offset = 3; offset >= 1; offset--) {
    const month = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - offset, 1)).toISOString().slice(0, 7);
    transactions.push(
      { id: month + "income", date: month + "-01", type: "profit", amount: 2000, budget: "Cash", description: "", recurrence: "", status: "posted" },
      { id: month + "spend", date: month + "-11", type: "expense", amount: 1800, budget: "Cash", description: "", recurrence: "", status: "posted" },
    );
  }
  const budgets: Record<string, Budget> = { Cash: { name: "Cash", balance: 1000, created: transactions[0].date } };
  const markup = renderToStaticMarkup(<AdvisoryScenarioPanel budgets={budgets} transactions={transactions} timeZone="UTC" />);
  assert.match(markup, /role="img"/);
  assert.match(markup, /Hypothetical balance comparison across 6 months/);
  assert.match(markup, /\$2,200\.00/);
  assert.match(markup, /Total cash flow/);
  assert.match(markup, /Monthly values/);
  assert.match(markup, /Forecast horizon/);
  assert.match(markup, /No account changes/);
});

test("changing amount, horizon and recurrence recalculates chart, without mutating ledger", async () => {
  const { Window } = await import("happy-dom");
  const window = new Window();
  const globals = {
    window, document: window.document, navigator: window.navigator,
    HTMLElement: window.HTMLElement, Node: window.Node, Event: window.Event,
    MutationObserver: window.MutationObserver,
  };
  const previous = Object.fromEntries(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  const { render, fireEvent, cleanup } = await import("@testing-library/react");
  try {
    const date = new Date();
    const transactions: Transaction[] = [];
    for (let offset = 3; offset >= 1; offset--) {
      const month = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - offset, 1)).toISOString().slice(0, 7);
      transactions.push(
        { id: month + "income", date: month + "-01", type: "profit", amount: 2000, budget: "Cash", description: "", recurrence: "", status: "posted" },
        { id: month + "spend", date: month + "-11", type: "expense", amount: 1800, budget: "Cash", description: "", recurrence: "", status: "posted" },
      );
    }
    const budgets: Record<string, Budget> = { Cash: { name: "Cash", balance: 1000, created: transactions[0].date } };
    const previousLedger = JSON.stringify({ budgets, transactions });
    const ui = render(<AdvisoryScenarioPanel budgets={budgets} transactions={transactions} timeZone="UTC" />);
    fireEvent.change(ui.getByLabelText("Amount (USD)"), { target: { value: "50" } });
    assert.match(ui.getByRole("img").getAttribute("aria-label") ?? "", /scenario ends at \$2,500\.00/i);
    fireEvent.change(ui.getByLabelText("Forecast horizon"), { target: { value: "3" } });
    assert.match(ui.getByRole("img").getAttribute("aria-label") ?? "", /scenario ends at \$1,750\.00/i);
    fireEvent.change(ui.getByLabelText("Frequency"), { target: { value: "once" } });
    assert.match(ui.getByRole("img").getAttribute("aria-label") ?? "", /scenario ends at \$1,650\.00/i);
    fireEvent.change(ui.getByLabelText("Amount (USD)"), { target: { value: "9999" } });
    assert.match(ui.getByRole("alert").textContent ?? "", /exceeds the recorded/);
    assert.equal(ui.queryByRole("img"), null);
    assert.equal(JSON.stringify({budgets, transactions}), previousLedger);
  } finally {
    cleanup();
    await window.happyDOM.close();
    for (const [key, descriptor] of Object.entries(previous)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
