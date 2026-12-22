import { browser } from "./dom";
import React from "react";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  render,
  fireEvent,
  waitFor,
  cleanup,
  within,
} from "@testing-library/react";
import App from "../src/App";
import ActiveBudgets from "../src/components/ActiveBudgets";
import RecentActivity from "../src/components/RecentActivity";
import {
  createBudget,
  addTransactions,
  emptyLedger,
  todayIn,
} from "../src/domain/ledger";
import type { Transaction } from "../src/types";

afterEach(() => {
  cleanup();
  browser.localStorage.clear();
});

const day = todayIn("UTC");
const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
const tx = (
  id: string,
  type: Transaction["type"],
  amount: number,
  date = day,
  description = "Test entry",
): Transaction => ({
  id,
  budget: "Everyday",
  type,
  amount,
  date,
  description,
  recurrence: "one-time",
});

test("dashboard totals use posted monthly income and spending, with real navigation", async () => {
  let ledger = createBudget(
    { ...emptyLedger(), timeZone: "UTC" },
    "Everyday",
    100,
    "daily",
  );
  ledger = addTransactions(ledger, [
    tx("a", "profit", 40),
    tx("b", "expense", 25),
    tx("c", "expense", 99, tomorrow),
  ]);
  browser.localStorage.setItem(
    "cashdiet:ledger:v1:phase6@example.test",
    JSON.stringify(ledger),
  );
  const view = render(<App />);
  fireEvent.change(view.getByLabelText("Name"), { target: { value: "Test" } });
  fireEvent.change(view.getByLabelText("Email"), {
    target: { value: "phase6@example.test" },
  });
  fireEvent.submit(
    view.getByRole("button", { name: "Open local profile" }).closest("form")!,
  );
  await waitFor(() =>
    assert.ok(view.getByRole("heading", { name: "Everyday" })),
  );
  const metrics = within(
    view.container.querySelector("#dashboard-statistics") as HTMLElement,
  );
  assert.ok(metrics.getByText("$115.00"));
  assert.ok(metrics.getByText("$40.00"));
  assert.ok(metrics.getByText("$25.00"));
  fireEvent.click(view.getByRole("button", { name: "View All" }));
  assert.equal(
    view.container.querySelector("#nav-budgets")?.getAttribute("aria-current"),
    "page",
  );
  fireEvent.click(view.getByRole("button", { name: "Settings" }));
  assert.ok(view.getByRole("heading", { name: "Workspace settings" }));
  fireEvent.click(view.getByRole("button", { name: "Add Transaction" }));
  assert.ok(view.getByRole("button", { name: "Confirm Transaction" }));
});

test("budget cards show actual negative balance and don't invent trends for empty or scheduled history", () => {
  const ledger = createBudget(
    { ...emptyLedger(), timeZone: "UTC" },
    "Everyday",
    -10,
    "daily",
  );
  const view = render(
    <ActiveBudgets
      budgets={ledger.budgets}
      transactions={[
        { ...tx("a", "expense", 1, tomorrow), status: "scheduled" },
      ]}
      onManageBudget={() => {}}
    />,
  );
  assert.ok(view.getByText("Negative balance"));
  assert.ok(view.getByText("No posted transactions yet"));
  assert.equal(view.queryByRole("img"), null);
});

test("recent activity labels follow ledger posting state, not merchant names", () => {
  const view = render(
    <RecentActivity
      mode="dashboard"
      transactions={[
        { ...tx("a", "expense", 5, day, "Starbucks"), status: "posted" },
        {
          ...tx("b", "expense", 6, tomorrow, "Test bill"),
          status: "scheduled",
        },
      ]}
    />,
  );
  assert.ok(view.getByText("Posted", { exact: true }));
  assert.ok(view.getByText("Scheduled", { exact: true }));
  assert.equal(view.queryByText("PENDING"), null);
});
