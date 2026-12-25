import { isDeepStrictEqual } from "node:util";
import { insertLedgerRows } from "./rows";
import { readLedger, type LedgerClient } from "./ledger-store";
import { DatabaseSync } from "node:sqlite";
import { mapLedger } from "./migration-plan";
import { normalizeLedger, cents } from "../../src/domain/ledger";

type Row = Record<string, any>;
type Client = LedgerClient;

// Caller supplies a dedicated PostgreSQL client and an offline, verified SQLite backup.
// Target schema must already exist and be empty. Never run against a live source.
export async function migrate(
  sourcePath: string,
  pg: Client,
  now = new Date(),
  options: { dryRun?: boolean } = {},
) {
  const source = new DatabaseSync(sourcePath, { readOnly: true });
  const tables = [
    "users",
    "sessions",
    "email_tokens",
    "auth_limits",
    "ledgers",
    "members",
    "budgets",
    "transactions",
    "bills",
    "financial_accounts",
    "budget_transfers",
  ];
  async function insert(table: string, row: Row) {
    if (!tables.includes(table)) throw new Error("Unknown table");
    const keys = Object.keys(row);
    if (!keys.every((k) => /^[a-z_]+$/.test(k)))
      throw new Error("Invalid column");
    await pg.query(
      'INSERT INTO "' +
        table +
        '" (' +
        keys.map((k) => '"' + k + '"').join(",") +
        ") VALUES (" +
        keys.map((_, i) => "$" + (i + 1)).join(",") +
        ")",
      keys.map((k) => row[k]),
    );
  }
  const counts: Record<string, number> = Object.fromEntries(
    tables.map((t) => [t, 0]),
  );
  async function add(table: string, row: Row) {
    await insert(table, row);
    counts[table]++;
  }
  let begun = false;
  try {
    source.exec("BEGIN");
    if (Number(source.prepare("PRAGMA user_version").get()!.user_version) !== 2)
      throw new Error("Expected SQLite schema version 2");
    if (
      source.prepare("PRAGMA integrity_check").get()!.integrity_check !== "ok"
    )
      throw new Error("Source integrity check failed");
    if (source.prepare("PRAGMA foreign_key_check").all().length)
      throw new Error("Source foreign key check failed");
    await pg.query("BEGIN");
    begun = true;
    await pg.query(
      "LOCK TABLE " + tables.join(",") + " IN ACCESS EXCLUSIVE MODE",
    );
    for (const table of tables) {
      const result = await pg.query("SELECT count(*) AS n FROM " + table);
      if (Number(result.rows[0].n) !== 0)
        throw new Error("Target must be empty");
    }
    for (const table of ["users", "sessions", "email_tokens", "auth_limits"]) {
      for (const row of source.prepare("SELECT * FROM " + table).iterate())
        await add(table, row);
    }
    for (const row of source.prepare("SELECT * FROM ledgers").iterate()) {
      const { data, ...metadata } = row;
      const ledger = normalizeLedger(JSON.parse(String(data)), now);
      const mapped = mapLedger(String(row.id), ledger, now);
      await add("ledgers", { ...metadata, time_zone: mapped.timeZone });
      await insertLedgerRows(pg, mapped);
      for (const table of [
        "budgets",
        "transactions",
        "bills",
        "financial_accounts",
        "budget_transfers",
      ] as const)
        counts[table] += mapped[table].length;

      // Check the reconstructed application snapshot as well as SQL aggregate balances.
      const reconstructed = await readLedger(
        pg,
        String(row.id),
        String(row.owner),
        now,
      );
      if (!reconstructed || reconstructed.version !== Number(row.version))
        throw new Error("Migrated workspace or revision mismatch");
      if (
        !isDeepStrictEqual(
          JSON.parse(JSON.stringify(reconstructed.ledger)),
          JSON.parse(JSON.stringify(ledger)),
        )
      )
        throw new Error("Ledger round-trip mismatch");
      const day = new Intl.DateTimeFormat("en-CA", {
        timeZone: ledger.timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(now);
      const date = ["year", "month", "day"]
        .map((k) => day.find((p) => p.type === k)!.value)
        .join("-");
      const result = await pg.query(
        "SELECT b.id, b.opening_balance_cents + COALESCE(SUM(CASE WHEN t.type='profit' THEN t.amount_cents ELSE -t.amount_cents END),0) + COALESCE((SELECT SUM(CASE WHEN x.to_budget_id=b.id THEN x.amount_cents ELSE -x.amount_cents END) FROM budget_transfers x WHERE x.ledger_id=b.ledger_id AND (x.from_budget_id=b.id OR x.to_budget_id=b.id) AND x.date <= $2::date),0) AS balance FROM budgets b LEFT JOIN transactions t ON t.ledger_id=b.ledger_id AND t.budget_id=b.id AND t.date <= $2::date WHERE b.ledger_id=$1 GROUP BY b.ledger_id,b.id,b.opening_balance_cents",
        [row.id, date],
      );
      const expected = new Map(
        Object.values(ledger.budgets).map((b) => [b.id, cents(b.balance)]),
      );
      if (
        result.rows.length !== expected.size ||
        result.rows.some((b) => expected.get(b.id) !== Number(b.balance))
      )
        throw new Error("Balance reconciliation failed");
    }
    for (const row of source.prepare("SELECT * FROM members").iterate())
      await add("members", row);
    for (const table of tables) {
      const result = await pg.query("SELECT count(*) AS n FROM " + table);
      if (Number(result.rows[0].n) !== counts[table])
        throw new Error("Row count mismatch: " + table);
      if (
        ![
          "budgets",
          "transactions",
          "bills",
          "financial_accounts",
          "budget_transfers",
        ].includes(table)
      ) {
        const sourceCount = source
          .prepare("SELECT count(*) AS n FROM " + table)
          .get()!.n;
        if (Number(sourceCount) !== counts[table])
          throw new Error("Source row count mismatch: " + table);
      }
    }
    await pg.query(options.dryRun ? "ROLLBACK" : "COMMIT");
    begun = false;
    return counts;
  } catch (error) {
    if (begun) await pg.query("ROLLBACK");
    throw error;
  } finally {
    source.close();
  }
}
