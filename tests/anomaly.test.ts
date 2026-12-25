import { test } from "node:test";
import assert from "node:assert/strict";
import { detectPurchaseSpikes } from "../src/domain/anomaly";
import type { Transaction } from "../src/types";
const now = new Date("2026-12-25T12:00:00Z");
const tx = (
  id: string,
  date: string,
  amount: number,
  budget = "Food",
): Transaction => ({
  id,
  date,
  amount,
  budget,
  type: "expense",
  recurrence: "one-time",
  description: id,
});
const normal = [1, 2, 3, 4, 5, 6].map((i) =>
  tx(String(i), `2026-12-0${i}`, 20 + (i % 2)),
);
test("spikes are measured against earlier purchases, with known synthetic expected results", () => {
  const result = detectPurchaseSpikes(
    [
      ...normal,
      tx("ordinary", "2026-12-08", 23),
      tx("spike", "2026-12-09", 100),
    ],
    "UTC",
    now,
  );
  assert.deepEqual(
    result.alerts.map((a) => a.transaction.id),
    ["spike"],
  );
  assert.equal(result.alerts[0].priorCount, 7);
});
test("same-day and future purchases cannot train a candidate and sparse groups cannot be flagged", () => {
  const sameDay = normal.map((t) => ({ ...t, date: "2026-12-08" }));
  const result = detectPurchaseSpikes(
    [
      ...sameDay,
      tx("candidate", "2026-12-08", 200),
      tx("future", "2027-01-01", 1000),
      tx("other", "2026-12-09", 300, "Rent"),
    ],
    "UTC",
    now,
  );
  assert.equal(result.evaluated, 0);
  assert.equal(result.alerts.length, 0);
});
test("net activity after a candidate cannot change its earlier baseline", () => {
  const first = detectPurchaseSpikes(
    [...normal, tx("spike", "2026-12-09", 100)],
    "UTC",
    now,
  );
  const later = detectPurchaseSpikes(
    [
      ...normal,
      tx("spike", "2026-12-09", 100),
      ...Array.from({ length: 20 }, (_, i) =>
        tx(`later-${i}`, "2026-12-20", 200),
      ),
    ],
    "UTC",
    now,
  );
  assert.deepEqual(
    later.alerts.find((a) => a.transaction.id === "spike"),
    first.alerts[0],
  );
});
