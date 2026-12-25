import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCSV } from "../src/domain/csv";
import {
  addTransactions,
  createBudget,
  emptyLedger,
} from "../src/domain/ledger";
import {
  detectStatementMapping,
  parseStatement,
  statementTransactions,
  planStatementImport,
  importReport,
  applyStatementImport,
} from "../src/domain/statement-import";

const statement =
  "Date,Description,Amount,Type,Budget\r\n2020-01-01,Pay,100.01,Credit,General\r\n2020-01-02,Coffee,5.25,Debit,General\r\n2020-01-02,Coffee,5.25,Debit,General\r\n2099-01-01,Future,10.00,Debit,New";
const parsed = (text = statement) => {
  const [headers, ...records] = parseCSV(text);
  return parseStatement(
    headers,
    records,
    detectStatementMapping(headers),
    false,
  );
};
const items = (prefix = "first") =>
  statementTransactions(parsed().rows, (n) => prefix + n);
const fixture = () => createBudget(emptyLedger(), "General", 0, "general");

test("statement ingestion resolves headers only when unambiguous and rejects overlapping mappings", () => {
  const h = ["Date", "Posting Date", "Description", "Amount"];
  const rows = [["2020-01-01", "2020-01-02", "Pay", "1.00"]];
  const m = detectStatementMapping(h);
  assert.equal(m.date, -1);
  assert.ok(parseStatement(h, rows, m, false).mappingError);
  assert.ok(parseStatement(h, rows, { ...m, date: 2 }, false).mappingError);
  const r = parseStatement(h, rows, { ...m, date: 0 }, false);
  assert.equal(r.rows[0].date, "2020-01-01");
  assert.equal(r.issues.length, 0);
});

test("statement validation reports rejected records and validates descriptions, budgets and field count", () => {
  const [head, ...body] = parseCSV(
    "Date,Description,Amount,Type,Budget\n2020-01-01,Good,2.50,Credit,A\n2020-01-01,Bad,1,2,Debit,A\n2020-02-30,Bad,1.00,Debit,A\n2020-01-01,,1,Debit,A\n2020-01-01,Bad,1,Unknown,A\n2020-01-01,Bad,1,Debit,__proto__\n2020-01-01,Bad,1,Debit," +
      "b".repeat(121),
  );
  const result = parseStatement(
    head,
    body,
    detectStatementMapping(head),
    false,
  );
  assert.equal(result.rows.length, 1);
  assert.deepEqual(
    result.issues.map((i) => i.record),
    [3, 4, 5, 6, 7, 8],
  );
  assert.equal(result.rows.length + result.issues.length, body.length);
});

test("statement sign convention is explicit and a valid debit/credit field takes precedence", () => {
  const h = ["Date", "Merchant", "Amount", "Type"];
  const records = [
    ["2020-01-01", "A", "1.23", ""],
    ["2020-01-01", "B", "-1.23", ""],
    ["2020-01-01", "C", "-1.23", "CR"],
  ];
  const m = detectStatementMapping(h);
  assert.deepEqual(
    parseStatement(h, records, m, false).rows.map((r) => r.type),
    ["profit", "expense", "profit"],
  );
  assert.deepEqual(
    parseStatement(h, records, m, true).rows.map((r) => r.type),
    ["expense", "profit", "profit"],
  );
});

test("selected versus skipped versus inserted cents reconcile and repeated identical purchases retain multiplicity", () => {
  const input = items();
  const state = addTransactions(
    fixture(),
    [{ ...input[1], id: "already-saved" }],
    true,
  );
  const before = structuredClone(state);
  const p = planStatementImport(
    state.transactions,
    input,
    Object.keys(state.budgets),
  );
  assert.deepEqual(p.selected, {
    rows: 4,
    incomeCents: 10001,
    expenseCents: 2050,
    netCents: 7951,
  });
  assert.deepEqual(p.duplicates, {
    rows: 1,
    incomeCents: 0,
    expenseCents: 525,
    netCents: -525,
  });
  assert.deepEqual(p.inserted, {
    rows: 3,
    incomeCents: 10001,
    expenseCents: 1525,
    netCents: 8476,
  });
  assert.deepEqual(p.duplicateIndexes, [1]);
  const next = applyStatementImport(state, input, importReport(p));
  assert.deepEqual(state, before);
  assert.equal(next.transactions.length, 4);
  assert.equal(next.budgets.General.balance, 89.51);
  assert.equal(next.budgets.New.balance, 0);
  assert.equal(
    next.transactions.find((t) => t.budget === "New")?.status,
    "scheduled",
  );
  const repeat = items("repeat");
  const repeatPlan = planStatementImport(
    next.transactions,
    repeat,
    Object.keys(next.budgets),
  );
  assert.equal(repeatPlan.duplicates.rows, 4);
  assert.equal(repeatPlan.inserted.rows, 0);
  assert.equal(
    applyStatementImport(next, repeat, importReport(repeatPlan)),
    next,
  );
});

test("queued changes invalidate a stale reconciliation and do not mutate the ledger", () => {
  const state = fixture(),
    input = items();
  const expected = importReport(
    planStatementImport(state.transactions, input, Object.keys(state.budgets)),
  );
  const changed = addTransactions(state, [{ ...input[0], id: "other" }], true);
  const before = structuredClone(changed);
  assert.throws(
    () => applyStatementImport(changed, input, expected),
    /workspace changed/,
  );
  assert.deepEqual(changed, before);
});

test("row edits are validated and excluded rows never commit", () => {
  const rs = parsed().rows;
  rs[0].excluded = true;
  rs[1].amount = "5junk";
  assert.throws(
    () => statementTransactions(rs, (n) => String(n)),
    /Invalid amount/,
  );
  rs[1].amount = "5.01";
  const tx = statementTransactions(rs, (n) => String(n));
  assert.equal(tx.length, 3);
  assert.equal(tx[0].amount, 5.01);
  assert.equal(
    tx.some((t) => t.type === "profit"),
    false,
  );
});

test("50,000-row statement fixture reconciles all counts and exact cents without writes", () => {
  const headers = ["Date", "Description", "Amount", "Type", "Budget"];
  const records = Array.from({ length: 50000 }, (_, i) => [
    "2020-01-01",
    `Purchase ${i}`,
    "0.01",
    "Debit",
    "General",
  ]);
  const result = parseStatement(
    headers,
    records,
    detectStatementMapping(headers),
    false,
  );
  assert.equal(result.issues.length, 0);
  const tx = statementTransactions(result.rows, (n) => String(n));
  const plan = planStatementImport([], tx, ["General"]);
  assert.equal(plan.selected.rows, 50000);
  assert.equal(plan.inserted.rows, 50000);
  assert.equal(plan.inserted.expenseCents, 50000);
  assert.equal(plan.duplicates.rows, 0);
});

test("account-scoped lineage survives budget reassignment and distinguishes identical purchases across sources", async () => {
  const { importedSources } = await import("../src/domain/statement-import");
  const { readStatementLineage } = await import("../src/domain/import-lineage");
  const { renameBudget } = await import("../src/domain/ledger");
  const input = statementTransactions(parsed().rows, (n) => "first-" + n, {
    account: "Main Checking",
    batch: "batch-1",
  });
  const initial = fixture();
  const p = planStatementImport(
    initial.transactions,
    input,
    Object.keys(initial.budgets),
  );
  const saved = applyStatementImport(initial, input, importReport(p));
  const renamed = renameBudget(saved, "General", "Daily");
  assert.equal(
    readStatementLineage(renamed.transactions[0].importKey)?.batch,
    "batch-1",
  );
  const same = statementTransactions(parsed().rows, (n) => "second-" + n, {
    account: "main checking",
    batch: "batch-2",
  });
  const samePlan = planStatementImport(
    renamed.transactions,
    same,
    Object.keys(renamed.budgets),
  );
  assert.equal(samePlan.inserted.rows, 0);
  const other = statementTransactions(parsed().rows, (n) => "third-" + n, {
    account: "Visa",
    batch: "batch-3",
  });
  const otherPlan = planStatementImport(
    renamed.transactions,
    other,
    Object.keys(renamed.budgets),
  );
  assert.equal(otherPlan.inserted.rows, 4);
  const next = applyStatementImport(renamed, other, importReport(otherPlan));
  assert.deepEqual(importedSources(next.transactions), [
    { account: "main checking", batches: 1, rows: 4 },
    { account: "visa", batches: 1, rows: 4 },
  ]);
});
test("tagged imports flag older unscoped matches instead of falsely identifying the source", () => {
  const original = items(),
    state = addTransactions(
      createBudget(fixture(), "New", 0, "new"),
      original,
      true,
    );
  const incoming = statementTransactions(
    parsed().rows,
    (n) => "incoming-" + n,
    { account: "Checking", batch: "batch" },
  );
  const p = planStatementImport(
    state.transactions,
    incoming,
    Object.keys(state.budgets),
  );
  assert.equal(p.inserted.rows, 4);
  assert.equal(p.possibleLegacyMatches, 4);
});
