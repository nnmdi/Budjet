import { randomUUID } from "node:crypto";
import type { LedgerClient } from "./ledger-store";
import type { mapLedger } from "./migration-plan";

type MappedLedger = ReturnType<typeof mapLedger>;
type Table = "budgets" | "transactions" | "bills";
type Row = MappedLedger[Table][number];

// Fixed identifiers and SQL types, never derived from external input.
const definitions = {
  budgets: {
    ledger_id: "text",
    id: "text",
    name: "text",
    created: "date",
    opening_balance_cents: "bigint",
    target_balance_cents: "bigint",
    position: "integer",
  },
  transactions: {
    ledger_id: "text",
    id: "text",
    budget_id: "text",
    date: "date",
    type: "text",
    amount_cents: "bigint",
    description: "text",
    recurrence: "text",
    import_key: "text",
    position: "integer",
  },
  bills: {
    ledger_id: "text",
    id: "text",
    budget_id: "text",
    name: "text",
    amount_cents: "bigint",
    frequency: "text",
    type: "text",
    icon: "text",
    due_date: "date",
    anchor_date: "date",
    position: "integer",
  },
} as const;

const columns = (table: Table) => Object.keys(definitions[table]);
const recordset = (table: Table, parameter: number) =>
  `jsonb_to_recordset($${parameter}::jsonb) AS incoming(${Object.entries(
    definitions[table],
  )
    .map(([key, type]) => `"${key}" ${type}`)
    .join(",")})`;

// One parameterized operation per batch rather than one network request per row.
export async function insertRows(
  client: LedgerClient,
  table: Table,
  rows: readonly Row[],
  upsert = false,
) {
  const keys = columns(table);
  const quoted = keys.map((key) => `"${key}"`);
  const mutable = keys.filter((key) => key !== "id" && key !== "ledger_id");
  const tuple = (alias: string) =>
    mutable.map((key) => `${alias}."${key}"`).join(",");
  const conflict = upsert
    ? ` ON CONFLICT(ledger_id,id) DO UPDATE SET ${mutable.map((key) => `"${key}"=EXCLUDED."${key}"`).join(",")}
    WHERE ROW(${tuple("target")}) IS DISTINCT FROM ROW(${tuple("EXCLUDED")})`
    : "";
  // Omit new values that equal the existing row; unchanged rows are never rewritten.
  for (let offset = 0; offset < rows.length; offset += 1000) {
    await client.query(
      `INSERT INTO ${table} AS target (${quoted.join(",")})
       SELECT ${quoted.map((key) => "incoming." + key).join(",")} FROM ${recordset(table, 1)} WHERE true${conflict}`,
      [JSON.stringify(rows.slice(offset, offset + 1000))],
    );
  }
}

async function deleteMissing(
  client: LedgerClient,
  table: Table,
  ledgerId: string,
  rows: readonly Row[],
) {
  await client.query(
    `DELETE FROM ${table} AS target WHERE target.ledger_id=$1
     AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset($2::jsonb) AS incoming(id text) WHERE incoming.id=target.id)`,
    [ledgerId, JSON.stringify(rows.map(({ id }) => ({ id })))],
  );
}

// Call only while holding the ledger's exclusive row lock, inside a transaction.
// Unique names/positions are immediate constraints. Temporarily move only rows
// whose keys change, then restore canonical values in the same transaction.
// Old budgets are deleted last because retained children may be re-parented.
export async function syncLedgerRows(
  client: LedgerClient,
  ledgerId: string,
  mapped: MappedLedger,
) {
  const prefix = `__cashdiet_stage_${randomUUID()}_`;
  const {
    rows: [check],
  } = await client.query(
    `SELECT EXISTS(SELECT 1 FROM budgets WHERE ledger_id=$1 AND (position<0 OR left(name,length($2))=$2))
      OR EXISTS(SELECT 1 FROM transactions WHERE ledger_id=$1 AND position<0)
      OR EXISTS(SELECT 1 FROM bills WHERE ledger_id=$1 AND position<0) AS collision`,
    [ledgerId, prefix],
  );
  if (check.collision || mapped.budgets.some((b) => b.name.startsWith(prefix)))
    throw new Error("Invalid ledger staging state");

  // Remove omitted children first to free their positions. Retained children
  // stay in place unless their contents or ordering change.
  await deleteMissing(client, "transactions", ledgerId, mapped.transactions);
  await deleteMissing(client, "bills", ledgerId, mapped.bills);

  await client.query(
    `UPDATE budgets AS target SET position=-target.position-1, name=$3 || target.position::text
     WHERE target.ledger_id=$1 AND NOT EXISTS (
       SELECT 1 FROM jsonb_to_recordset($2::jsonb) AS incoming(id text,name text,position integer)
       WHERE incoming.id=target.id AND incoming.name=target.name AND incoming.position=target.position
     )`,
    [
      ledgerId,
      JSON.stringify(
        mapped.budgets.map(({ id, name, position }) => ({
          id,
          name,
          position,
        })),
      ),
      prefix,
    ],
  );
  await insertRows(client, "budgets", mapped.budgets, true);

  for (const table of ["transactions", "bills"] as const) {
    const rows = mapped[table];
    await client.query(
      `UPDATE ${table} AS target SET position=-target.position-1
       FROM jsonb_to_recordset($2::jsonb) AS incoming(id text,position integer)
       WHERE target.ledger_id=$1 AND target.id=incoming.id AND target.position<>incoming.position`,
      [
        ledgerId,
        JSON.stringify(rows.map(({ id, position }) => ({ id, position }))),
      ],
    );
    await insertRows(client, table, rows, true);
  }

  await deleteMissing(client, "budgets", ledgerId, mapped.budgets);
}

export async function insertLedgerRows(
  client: LedgerClient,
  mapped: MappedLedger,
) {
  for (const table of ["budgets", "transactions", "bills"] as const)
    await insertRows(client, table, mapped[table]);
}
