import "./dom";
import React, { useState } from "react";
import assert from "node:assert/strict";
import { test, afterEach } from "node:test";
import { render, fireEvent, waitFor, cleanup } from "@testing-library/react";
import FinancialAccounts from "../src/components/FinancialAccounts";
import {
  createBudget,
  emptyLedger,
  setFinancialAccount,
  type Ledger,
} from "../src/domain/ledger";
afterEach(cleanup);
test("accounts and transfers accept explicit inputs and report actual saved results", async () => {
  const initial = createBudget(
    createBudget(
      setFinancialAccount(emptyLedger(), "Checking"),
      "Income",
      500,
      "income",
    ),
    "Food",
    0,
    "food",
  );
  function Harness() {
    const [ledger, setLedger] = useState(initial);
    const edit = async (f: (l: Ledger) => Ledger) => {
      setLedger(f(ledger));
      return true;
    };
    return <FinancialAccounts ledger={ledger} edit={edit} busy={false} />;
  }
  const view = render(<Harness />);
  assert.ok(view.getByText(/Actual balance unknown/));
  fireEvent.click(view.getByRole("button", { name: "Edit starting balance" }));
  fireEvent.change(view.getByLabelText("Starting balance ($, optional)"), {
    target: { value: "200" },
  });
  fireEvent.submit(
    view.getByRole("button", { name: "Save account" }).closest("form")!,
  );
  await waitFor(() => assert.ok(view.getByText("Estimated account balance")));
  fireEvent.change(view.getByLabelText("From budget"), {
    target: { value: "income" },
  });
  fireEvent.change(view.getByLabelText("To budget"), {
    target: { value: "food" },
  });
  fireEvent.change(view.getByLabelText("Amount ($)"), {
    target: { value: "100" },
  });
  fireEvent.submit(
    view.getByRole("button", { name: "Transfer funds" }).closest("form")!,
  );
  await waitFor(() => assert.ok(view.getByText("Income → Food")));
  assert.ok(
    view.getByText(
      "Transfer saved. Your total funds and cash flow are unchanged.",
    ),
  );
});
