import { normalizeLedger, type Ledger } from "../../src/domain/ledger";
import { mapLedger } from "./migration-plan";
import { syncLedgerRows } from "./rows";

// A checked-out PostgreSQL client; callers must wrap reads/writes in a transaction.
export interface LedgerClient {
  query(
    sql: string,
    values?: any[],
  ): Promise<{ rows: any[]; rowCount: number | null }>;
}
export async function readLedger(
  client: LedgerClient,
  id: string,
  userId: string,
  now = new Date(),
) {
  // Lock first, then check access in a fresh READ COMMITTED statement.
  // A reader waiting behind a revoke must not reuse a stale membership snapshot.
  const {
    rows: [head],
  } = await client.query(
    "SELECT time_zone,version FROM ledgers WHERE id=$1 FOR SHARE",
    [id],
  );
  if (!head) return null;
  const access = await client.query(
    "SELECT 1 FROM ledgers WHERE id=$1 AND (owner=$2 OR EXISTS(SELECT 1 FROM members WHERE ledger_id=$1 AND user_id=$2))",
    [id, userId],
  );
  if (!access.rowCount) return null;
  const { rows: budgets } = await client.query(
    "SELECT id,name,opening_balance_cents,target_balance_cents,to_char(created,'YYYY-MM-DD') AS created FROM budgets WHERE ledger_id=$1 ORDER BY position",
    [id],
  );
  const { rows: transactions } = await client.query(
    "SELECT id,budget_id,type,amount_cents,description,recurrence,import_key,to_char(date,'YYYY-MM-DD') AS date FROM transactions WHERE ledger_id=$1 ORDER BY position",
    [id],
  );
  const { rows: bills } = await client.query(
    "SELECT id,budget_id,name,amount_cents,frequency,type,icon,to_char(due_date,'YYYY-MM-DD') AS due_date,to_char(anchor_date,'YYYY-MM-DD') AS anchor_date FROM bills WHERE ledger_id=$1 ORDER BY position",
    [id],
  );
  const names = new Map(budgets.map((b) => [b.id, b.name]));
  const ledger: Ledger = {
    schemaVersion: 1,
    timeZone: head.time_zone,
    budgets: Object.fromEntries(
      budgets.map((b) => [
        b.name,
        {
          id: b.id,
          name: b.name,
          created: b.created,
          openingBalanceCents: Number(b.opening_balance_cents),
          balance: Number(b.opening_balance_cents) / 100,
          ...(b.target_balance_cents === null
            ? {}
            : { targetBalance: Number(b.target_balance_cents) / 100 }),
        },
      ]),
    ),
    transactions: transactions.map((t) => ({
      id: t.id,
      budget: names.get(t.budget_id)!,
      budgetId: t.budget_id,
      date: t.date,
      type: t.type,
      amount: Number(t.amount_cents) / 100,
      description: t.description,
      recurrence: t.recurrence,
      ...(t.import_key === null ? {} : { importKey: t.import_key }),
    })),
    bills: bills.map((b) => ({
      id: b.id,
      name: b.name,
      amount: Number(b.amount_cents) / 100,
      frequency: b.frequency,
      type: b.type,
      icon: b.icon,
      dueDate: b.due_date,
      anchorDate: b.anchor_date,
      ...(b.budget_id === null ? {} : { budget: names.get(b.budget_id)! }),
    })),
  };
  return {
    ledger: normalizeLedger(ledger, now),
    version: Number(head.version),
  };
}

// Must run inside a transaction, with rollback on any error.
export async function replaceLedger(
  client: LedgerClient,
  id: string,
  userId: string,
  raw: Ledger,
  version: number,
  now = new Date(),
) {
  if (!Number.isSafeInteger(version) || version < 1)
    throw new Error("Invalid revision");
  const ledger = normalizeLedger(raw, now);
  const mapped = mapLedger(id, ledger, now);
  const result = await client.query(
    "UPDATE ledgers SET time_zone=$3,version=version+1 WHERE id=$1 AND version=$4 AND (owner=$2 OR EXISTS(SELECT 1 FROM members WHERE ledger_id=$1 AND user_id=$2))",
    [id, userId, mapped.timeZone, version],
  );
  if (result.rowCount !== 1) return null;
  await syncLedgerRows(client, id, mapped);
  return { ledger, version: version + 1 };
}
