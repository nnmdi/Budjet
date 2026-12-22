// Test-only benchmark. The original replacement strategy never enters application code.
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import os from "node:os";
import { withDatabase } from "./postgres-harness";
import { normalizeLedger, type Ledger } from "../src/domain/ledger";
import {
  replaceLedger,
  readLedger,
  type LedgerClient,
} from "../server/postgres/ledger-store";
import {
  inTransaction,
  type TransactionPool,
} from "../server/postgres/transaction";
import { mapLedger } from "../server/postgres/migration-plan";
import { insertLedgerRows } from "../server/postgres/rows";

// Baseline reproduced from the original uploaded ledger-store.ts (prior to Phase 4.5).
async function legacyReplaceLedger(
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
  await client.query("DELETE FROM bills WHERE ledger_id=$1", [id]);
  await client.query("DELETE FROM transactions WHERE ledger_id=$1", [id]);
  await client.query("DELETE FROM budgets WHERE ledger_id=$1", [id]);
  for (const [table, rows] of [
    ["budgets", mapped.budgets],
    ["transactions", mapped.transactions],
    ["bills", mapped.bills],
  ] as const) {
    for (const row of rows) {
      const columns = Object.keys(row);
      await client.query(
        `INSERT INTO ${table} (${columns.join(",")}) VALUES (${columns.map((_, i) => "$" + (i + 1)).join(",")})`,
        Object.values(row),
      );
    }
  }
  return { ledger, version: version + 1 };
}

const now = new Date("2026-12-21T12:00:00Z");
const sizes = [1000, 10000, 50000] as const;
const trials = 8;
const userId = "benchmark-only";
function fixtures(size: number): Ledger {
  const budgets = Object.fromEntries(
    Array.from({ length: 5 }, (_, i) => [
      "Category " + i,
      {
        id: "b" + i,
        name: "Category " + i,
        created: "2020-01-01",
        openingBalanceCents: 100000000,
        balance: 1000000,
      },
    ]),
  );
  return normalizeLedger(
    {
      schemaVersion: 1,
      timeZone: "UTC",
      budgets,
      transactions: Array.from({ length: size }, (_, i) => ({
        id: "tx-" + i.toString().padStart(5, "0"),
        budget: "Category " + (i % 5),
        date: `2026-${String(1 + (Math.floor(i / 28) % 11)).padStart(2, "0")}-${String(1 + (i % 28)).padStart(2, "0")}`,
        type: i % 7 === 0 ? "profit" : "expense",
        amount: (100 + (i % 9000)) / 100,
        description: "Benchmark transaction " + i,
        recurrence: "one-time",
      })),
      bills: [],
    },
    now,
  );
}
const percentile = (data: number[], p: number) =>
  [...data].sort((a, b) => a - b)[Math.max(0, Math.ceil(p * data.length) - 1)];
const round = (n: number) => Math.round(n * 100) / 100;
type Sample = {
  elapsedMs: number;
  queryCalls: number;
  transactionRowsRewritten: number;
};
type Mode = "legacy" | "incremental";
const results: any[] = [];
await withDatabase(async (pool) => {
  const {
    rows: [metadata],
  } = await pool.query(
    "SELECT version() AS version, current_setting('fsync') AS fsync, current_setting('synchronous_commit') AS synchronous_commit",
  );
  await pool.query(
    "INSERT INTO users(id,email,name,password,verified_at) VALUES($1,$2,$3,$4,$5)",
    [userId, "bench@example.test", "Benchmark", "not-a-login-hash", Date.now()],
  );
  for (const size of sizes) {
    const fixture = fixtures(size);
    const ledgers = {
      legacy: "legacy-" + size,
      incremental: "incremental-" + size,
    };
    const versions = { legacy: 1, incremental: 1 };
    const samples: Record<Mode, Sample[]> = { legacy: [], incremental: [] };
    for (const mode of ["legacy", "incremental"] as const) {
      const id = ledgers[mode];
      await inTransaction(pool, async (client) => {
        await client.query(
          "INSERT INTO ledgers(id,owner,kind,version,time_zone) VALUES($1,$2,'room',1,'UTC')",
          [id, userId],
        );
        await insertLedgerRows(client, mapLedger(id, fixture, now));
      });
    }
    await pool.query("ANALYZE transactions");
    for (let trial = -1; trial < trials; trial++) {
      // Alternate execution order to reduce systematic cache/order bias.
      const order: Mode[] =
        trial % 2 === 0 ? ["legacy", "incremental"] : ["incremental", "legacy"];
      for (const mode of order) {
        const id = ledgers[mode];
        const next = structuredClone(fixture);
        next.transactions[Math.floor(size / 2)].description =
          "Edited during trial " + trial;
        const before = await pool.query(
          "SELECT id,xmin::text AS revision FROM transactions WHERE ledger_id=$1",
          [id],
        );
        const old = new Map(before.rows.map((row) => [row.id, row.revision]));
        let queryCalls = 0;
        const counted: TransactionPool = {
          async connect() {
            const client = await pool.connect();
            return {
              query(sql, values) {
                queryCalls++;
                return client.query(sql, values);
              },
              release(error) {
                client.release(error);
              },
            };
          },
        };
        const start = performance.now();
        const saved = await inTransaction(counted, (client) =>
          (mode === "legacy" ? legacyReplaceLedger : replaceLedger)(
            client,
            id,
            userId,
            next,
            versions[mode],
            now,
          ),
        );
        const elapsedMs = performance.now() - start;
        assert.ok(saved);
        versions[mode] = saved.version;
        const after = await pool.query(
          "SELECT id,xmin::text AS revision FROM transactions WHERE ledger_id=$1",
          [id],
        );
        const rewritten = after.rows.filter(
          (row) => old.get(row.id) !== row.revision,
        ).length;
        assert.equal(after.rowCount, size);
        assert.equal(rewritten, mode === "legacy" ? size : 1);
        const loaded = await inTransaction(pool, (client) =>
          readLedger(client, id, userId, now),
        );
        assert.deepEqual(loaded, saved);
        if (trial >= 0)
          samples[mode].push({
            elapsedMs: round(elapsedMs),
            queryCalls,
            transactionRowsRewritten: rewritten,
          });
      }
    }
    const summarize = (data: Sample[]) => {
      assert.equal(new Set(data.map((s) => s.queryCalls)).size, 1);
      assert.equal(
        new Set(data.map((s) => s.transactionRowsRewritten)).size,
        1,
      );
      return {
        p50Ms: round(
          percentile(
            data.map((s) => s.elapsedMs),
            0.5,
          ),
        ),
        p95Ms: round(
          percentile(
            data.map((s) => s.elapsedMs),
            0.95,
          ),
        ),
        queryCalls: data[0].queryCalls,
        transactionRowsRewritten: data[0].transactionRowsRewritten,
        samples: data,
      };
    };
    const legacy = summarize(samples.legacy),
      incremental = summarize(samples.incremental);
    // Query scoped to one ledger and budget; captures actual planner choice, not an assumed index.
    await pool.query("ANALYZE transactions");
    const { rows: plan } = await pool.query(
      "EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) SELECT date, SUM(CASE WHEN type='profit' THEN amount_cents ELSE -amount_cents END) AS net_cents FROM transactions WHERE ledger_id=$1 AND budget_id=$2 AND date >= $3::date AND date < $4::date GROUP BY date ORDER BY date",
      [ledgers.incremental, "b0", "2026-06-01", "2026-07-01"],
    );
    const entry = {
      size,
      legacy,
      incremental,
      medianSpeedup: round(legacy.p50Ms / incremental.p50Ms),
      queryReductionPercent: round(
        (1 - incremental.queryCalls / legacy.queryCalls) * 100,
      ),
      queryPlan: plan[0]["QUERY PLAN"][0],
    };
    results.push(entry);
    console.error(
      "Completed",
      size,
      "transactions:",
      JSON.stringify({
        legacyMs: legacy.p50Ms,
        incrementalMs: incremental.p50Ms,
        legacyQueries: legacy.queryCalls,
        incrementalQueries: incremental.queryCalls,
      }),
    );
  }
  console.log(
    JSON.stringify(
      {
        methodology: {
          trialsPerMode: trials,
          warmupsPerMode: 1,
          scope:
            "One description edit, transaction begin/settings/commit, normalization/mapping and database write; excludes seeding, verification, HTTP and read-back",
          percentile: "nearest rank",
          node: process.version,
          platform: os.platform(),
          architecture: os.arch(),
          postgres: metadata.version,
          fsync: metadata.fsync,
          synchronousCommit: metadata.synchronous_commit,
        },
        results,
      },
      null,
      2,
    ),
  );
});
