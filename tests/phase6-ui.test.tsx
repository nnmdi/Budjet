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

Object.defineProperty(globalThis, "FormData", {
  value: browser.FormData,
  configurable: true,
});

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
  const summary = view.getByRole("region", { name: "Spending Guard" });
  assert.equal(within(summary).queryByRole("progressbar"), null);
  fireEvent.click(within(summary).getByRole("button", { name: "Set limits" }));
  assert.equal(
    view.container.querySelector("#nav-budgets")?.getAttribute("aria-current"),
    "page",
  );
  assert.ok(view.getByRole("button", { name: "Close settings" }));
  fireEvent.change(view.getByLabelText("Monthly spending limit ($)"), {
    target: { value: "50" },
  });
  fireEvent.submit(
    view.getByRole("button", { name: "Save Everyday limits" }).closest("form")!,
  );
  const activeBudgets = within(
    view.container.querySelector("#active-budgets-section") as HTMLElement,
  );
  assert.equal(
    activeBudgets
      .getByRole("progressbar", { name: "Everyday monthly spending limit" })
      .getAttribute("aria-valuenow"),
    "50",
  );
  // The Overview card remains compact, but its budget meters still reflect saved limits.
  fireEvent.click(view.getByRole("button", { name: "Overview" }));
  const compact = view.getByRole("region", { name: "Spending Guard" });
  assert.equal(within(compact).queryByRole("progressbar"), null);
  assert.equal(
    within(compact).queryByLabelText("Monthly spending limit ($)"),
    null,
  );
  assert.ok(
    within(compact).getByText("1 of 1 budgets have monthly spending limits"),
  );
  assert.equal(
    view.container
      .querySelector("#active-budgets-section [role=progressbar]")
      ?.getAttribute("aria-valuenow"),
    "50",
  );
  fireEvent.click(view.getByRole("button", { name: "View All" }));
  assert.equal(
    view.container.querySelector("#nav-budgets")?.getAttribute("aria-current"),
    "page",
  );
  assert.ok(view.getByRole("region", { name: "Spending Guard" }));
  // No global Spending Guard panel distracts from other workspace tasks.
  for (const tab of [
    "Accounts",
    "Transactions",
    "Forecasts",
    "Calculator",
    "AI Assistant",
    "Settings",
  ]) {
    fireEvent.click(view.getByRole("button", { name: tab }));
    assert.equal(
      view.queryByRole("region", { name: "Spending Guard" }),
      null,
      tab,
    );
  }
  assert.ok(view.getByRole("heading", { name: "Workspace settings" }));
  fireEvent.click(view.getByRole("button", { name: "Add Transaction" }));
  assert.ok(view.getByRole("button", { name: "Confirm Transaction" }));
  assert.ok(view.getByRole("region", { name: "Spending Guard" }));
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

test("cash flow filters change totals, period selection exposes exact values", async () => {
  const { default: DashboardOverview } =
    await import("../src/components/DashboardOverview");
  const { monthlyCashflow, weeklyCashflow } =
    await import("../src/domain/cashflow");
  const now = new Date("2026-12-22T12:00:00Z");
  const items = [
    { ...tx("a", "profit", 20, "2026-12-01"), status: "posted" as const },
    { ...tx("b", "profit", 10, "2026-12-21"), status: "posted" as const },
    { ...tx("c", "expense", 5, "2026-12-22"), status: "posted" as const },
  ];
  const view = render(
    <DashboardOverview
      balance={25}
      budgetCount={1}
      cashflow={monthlyCashflow(items, "UTC", now)}
      weekly={weeklyCashflow(items, "UTC", now)}
    />,
  );
  assert.ok(view.getByText("$30.00"));
  assert.ok(view.getByText("December 22, 2026"));
  fireEvent.click(view.getByRole("button", { name: "This week" }));
  assert.ok(view.getByText("$10.00"));
  assert.equal(view.queryByText("$30.00"), null);
  const monday = view.getByRole("button", {
    name: "Mon: income $10.00, spending $0.00",
  });
  fireEvent.click(monday);
  assert.equal(monday.getAttribute("aria-pressed"), "true");
  assert.ok(view.getByText("Mon: Income $10.00 · Spending $0.00"));
  fireEvent.click(view.getByRole("button", { name: "This month" }));
  assert.ok(view.getByText("$30.00"));
});

test("sidebar collapses without removing labeled navigation or workspace actions", async () => {
  const { default: Sidebar } = await import("../src/components/Sidebar");
  const Wrapper = () => {
    const [collapsed, setCollapsed] = React.useState(false);
    return (
      <Sidebar
        collapsed={collapsed}
        onToggleCollapsed={() => setCollapsed((c) => !c)}
        currentTab="dashboard"
        onChangeTab={() => {}}
        online={true}
        roomId={null}
        activeUsers={[]}
        onTriggerNewScenario={() => {}}
        onShowJoinModal={() => {}}
        onDisconnectRoom={() => {}}
      />
    );
  };
  const view = render(<Wrapper />);
  fireEvent.click(view.getByRole("button", { name: "Collapse sidebar" }));
  assert.equal(
    view
      .getByRole("button", { name: "Expand sidebar" })
      .getAttribute("aria-expanded"),
    "false",
  );
  assert.ok(view.getByRole("button", { name: "Transactions" }));
  fireEvent.click(view.getByRole("button", { name: "Expand sidebar" }));
  assert.equal(
    view
      .getByRole("button", { name: "Collapse sidebar" })
      .getAttribute("aria-expanded"),
    "true",
  );
});

test("spending meter shows over-limit values without overflowing; budget goal independent", async () => {
  const { spendingStatus } = await import("../src/domain/overspending");
  const initial = createBudget(
    { ...emptyLedger(), timeZone: "UTC" },
    "Everyday",
    200,
    "daily",
  );
  const ledger = addTransactions(initial, [tx("a", "expense", 120)]);
  ledger.budgets.Everyday.targetBalance = 100;
  const states = spendingStatus(ledger, { daily: { limit: 100, reserve: 0 } });
  const view = render(
    <ActiveBudgets
      layout="overview"
      budgets={ledger.budgets}
      transactions={ledger.transactions}
      spendingStates={states}
      onManageBudget={() => {}}
    />,
  );
  const meter = view.getByRole("progressbar", {
    name: "Everyday monthly spending limit",
  });
  assert.equal(meter.getAttribute("aria-valuenow"), "100");
  assert.equal(meter.getAttribute("aria-valuetext"), "120% used");
  assert.ok(view.getByText("$20.00 over"));
  assert.equal(
    view
      .getByRole("progressbar", { name: "Everyday goal progress" })
      .getAttribute("aria-valuenow"),
    "80",
  );
});
