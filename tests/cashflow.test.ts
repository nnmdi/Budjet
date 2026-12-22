import { test } from "node:test";
import assert from "node:assert/strict";
import { monthlyCashflow } from "../src/domain/cashflow";
import type { Transaction } from "../src/types";

function tx(
  id: string,
  date: string,
  type: Transaction["type"],
  amount: number,
  status: Transaction["status"] = "posted",
): Transaction {
  return {
    id,
    date,
    type,
    amount,
    status,
    budget: "Test",
    description: "Test",
    recurrence: "one-time",
  };
}

test("monthly cashflow groups real posted entries in elapsed periods using exact cents", () => {
  const result = monthlyCashflow(
    [
      tx("prior", "2026-11-30", "profit", 200),
      tx("a", "2026-12-01", "profit", 0.1),
      tx("b", "2026-12-07", "profit", 0.2),
      tx("c", "2026-12-08", "expense", 0.23),
      tx("d", "2026-12-16", "expense", 0.01),
      tx("future", "2026-12-22", "expense", 99, "scheduled"),
      tx("next", "2027-01-01", "profit", 500, "scheduled"),
    ],
    "UTC",
    new Date("2026-12-20T15:00:00Z"),
  );
  assert.equal(result.incomeCents, 30);
  assert.equal(result.spendingCents, 24);
  assert.equal(result.netCents, 6);
  assert.deepEqual(result.periods, [
    { label: "1–7", incomeCents: 30, spendingCents: 0 },
    { label: "8–14", incomeCents: 0, spendingCents: 23 },
    { label: "15–20", incomeCents: 0, spendingCents: 1 },
  ]);
});

test("cashflow month and cutoff follow the ledger timezone at UTC midnight", () => {
  const now = new Date("2027-01-01T00:30:00Z");
  const items = [
    tx("a", "2026-12-31", "profit", 12),
    tx("b", "2027-01-01", "expense", 7, "scheduled"),
  ];
  const chicago = monthlyCashflow(items, "America/Chicago", now);
  assert.equal(chicago.month, "2026-12");
  assert.equal(chicago.incomeCents, 1200);
  assert.equal(chicago.spendingCents, 0);
  assert.equal(chicago.periods.at(-1)?.label, "29–31");
  const utc = monthlyCashflow(items, "UTC", now);
  assert.equal(utc.month, "2027-01");
  assert.equal(utc.incomeCents, 0);
  assert.equal(utc.spendingCents, 700);
  assert.deepEqual(
    utc.periods.map((p) => p.label),
    ["1"],
  );
});

test("empty cashflow has zero totals and never synthesizes activity", () => {
  const result = monthlyCashflow([], "UTC", new Date("2027-02-28T12:00:00Z"));
  assert.equal(result.periods.length, 4);
  assert.equal(result.netCents, 0);
  assert.ok(
    result.periods.every((p) => p.incomeCents === 0 && p.spendingCents === 0),
  );
});

test("weekly cashflow starts Monday, crosses month/year, and excludes future rows", async () => {
  const { weeklyCashflow } = await import("../src/domain/cashflow");
  const result = weeklyCashflow(
    [
      tx("before", "2026-12-27", "profit", 30),
      tx("mon", "2026-12-28", "profit", 12),
      tx("thu", "2026-12-31", "expense", 3),
      tx("fri", "2027-01-01", "expense", 2),
      tx("future", "2027-01-02", "expense", 100, "scheduled"),
    ],
    "UTC",
    new Date("2027-01-01T12:00:00Z"),
  );
  assert.equal(result.start, "2026-12-28");
  assert.equal(result.incomeCents, 1200);
  assert.equal(result.spendingCents, 500);
  assert.deepEqual(
    result.periods.map((p) => p.label),
    ["Mon", "Tue", "Wed", "Thu", "Fri"],
  );
});

test("weekly cashflow respects workspace timezone and formats dates without shifting them", async () => {
  const { weeklyCashflow } = await import("../src/domain/cashflow");
  const { formatLedgerDate } = await import("../src/utils");
  const result = weeklyCashflow(
    [],
    "America/Chicago",
    new Date("2027-01-04T00:30:00Z"),
  );
  assert.equal(result.start, "2026-12-28");
  assert.equal(result.day, "2027-01-03");
  assert.equal(formatLedgerDate("2026-12-22"), "December 22, 2026");
});
