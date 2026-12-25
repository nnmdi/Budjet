import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseCSV,
  stringifyCSV,
  moneyFromCSV,
  dateFromCSV,
} from "../src/domain/csv";
test("CSV round trip preserves commas, escaped quotes, multiline fields and BOM", () => {
  const rows = [
    ["Budget", "Description"],
    ["Food, family", 'A "quoted" merchant\nand another line'],
  ];
  assert.deepEqual(parseCSV("\uFEFF" + stringifyCSV(rows)), rows);
});
test("CSV rejects unclosed quotes and malformed money/dates instead of inventing values", () => {
  assert.throws(() => parseCSV('a,"b'));
  assert.throws(() => moneyFromCSV("oops"));
  assert.throws(() => moneyFromCSV("10junk"));
  assert.throws(() => moneyFromCSV("0"));
  assert.throws(() => dateFromCSV("not a date"));
  assert.throws(() => dateFromCSV("2026-02-30"));
  assert.equal(dateFromCSV("1/31/2026"), "2026-01-31");
  assert.equal(moneyFromCSV("($1,234.56)"), -1234.56);
});
test("CSV export neutralizes spreadsheet formulas in text without changing numeric amounts", () => {
  assert.equal(
    stringifyCSV([["=1+1", -100, "@SUM(A:A)"]]),
    '"\'=1+1",-100,"\'@SUM(A:A)"',
  );
});

test("CSV amount and date validation never silently repairs malformed values", () => {
  for (const raw of [
    "1,2",
    "1 2",
    "1$2",
    "(-10)",
    "1,23.45",
    "1.234",
    "10000000001",
  ])
    assert.throws(() => moneyFromCSV(raw), Error, raw);
  for (const raw of ["2026-01-01garbage", "2026-01-01T99:99", "2026-02-29"])
    assert.throws(() => dateFromCSV(raw), Error, raw);
  assert.equal(moneyFromCSV("-$1,234.56"), -1234.56);
  assert.equal(dateFromCSV("2026-01-01T23:59:59Z"), "2026-01-01");
});
test("CSV size and data record limits also include the final record", () => {
  assert.equal(parseCSV("a\n" + "b\n".repeat(49999) + "b").length, 50001);
  assert.throws(() => parseCSV("a\n" + "b\n".repeat(50000) + "b"), /50,000/);
  assert.throws(() => parseCSV("é".repeat(5_000_001)), /10 MB/);
});
