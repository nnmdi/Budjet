import { browser } from "./dom";
import React from "react";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  render,
  fireEvent,
  waitFor,
  cleanup,
  act,
} from "@testing-library/react";
import ImportTransactions from "../src/components/ImportTransactions";
afterEach(cleanup);
const upload = (view: ReturnType<typeof render>, content: string) => {
  const file = new browser.File([content], "statement.csv", {
    type: "text/csv",
  });
  fireEvent.change(view.getByLabelText("Choose a CSV statement"), {
    target: { files: [file] },
  });
};
const csv =
  "Date,Description,Amount\n2020-01-01,Pay,5.25\n2020-01-02,Coffee,-1.10";
test("importer does not contain sample data and blocks rejected source records", async () => {
  let calls = 0;
  const view = render(
    <ImportTransactions
      existingBudgets={[]}
      existingTransactions={[]}
      onImportComplete={async () => {
        calls++;
        return true;
      }}
      onCancel={() => {}}
    />,
  );
  assert.equal(view.queryByText(/load sample/i), null);
  upload(view, csv + "\n2020-02-30,Invalid,1");
  await waitFor(() =>
    assert.match(view.getByRole("alert").textContent!, /1 rejected record/),
  );
  assert.equal(
    (view.getByRole("button", { name: "Confirm import" }) as HTMLButtonElement)
      .disabled,
    true,
  );
  assert.equal(calls, 0);
});
test("importer retains preview on failed save, prevents repeated submits and shows receipt only on success", async () => {
  const pending: ((value: boolean) => void)[] = [];
  const reports: any[] = [];
  const view = render(
    <ImportTransactions
      existingBudgets={[]}
      existingTransactions={[]}
      onImportComplete={async (tx, report) => {
        reports.push(report);
        return new Promise<boolean>((resolve) => pending.push(resolve));
      }}
      onCancel={() => {}}
    />,
  );
  upload(view, csv);
  await waitFor(() =>
    assert.ok(view.getByLabelText("Source account nickname")),
  );
  fireEvent.change(view.getByLabelText("Source account nickname"), {
    target: { value: "Checking" },
  });
  await waitFor(() => assert.ok(view.getByText("Import reconciliation")));
  const button = view.getByRole("button", { name: "Confirm import" });
  fireEvent.click(button);
  fireEvent.click(button);
  assert.equal(pending.length, 1);
  assert.equal(view.queryByText("Import applied"), null);
  await act(async () => pending[0](false));
  assert.match(view.getByRole("alert").textContent!, /Save not confirmed/);
  assert.ok(view.getByText("Import reconciliation"));
  fireEvent.click(view.getByRole("button", { name: "Confirm import" }));
  await act(async () => pending[1](true));
  await waitFor(() => assert.ok(view.getByText("Import applied")));
  assert.equal(reports[0].inserted.netCents, 415);
  assert.deepEqual(reports[0], reports[1]);
});
