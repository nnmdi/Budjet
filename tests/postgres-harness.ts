// Test-only disposable database harness. Never reads DATABASE_URL.
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import pg from "pg";
import { PostgresStore } from "../server/postgres/store";

const testUrl = process.env.CASH_DIET_TEST_DATABASE_URL;
if (!testUrl)
  throw new Error(
    "Set CASH_DIET_TEST_DATABASE_URL to a disposable loopback PostgreSQL server's postgres database",
  );
const adminUrl = new URL(testUrl);
if (
  !["postgres:", "postgresql:"].includes(adminUrl.protocol) ||
  !["127.0.0.1", "localhost", "[::1]"].includes(adminUrl.hostname) ||
  adminUrl.pathname !== "/postgres" ||
  adminUrl.search ||
  adminUrl.hash
)
  throw new Error(
    "Tests require a loopback postgres database URL without extra parameters",
  );
const schema = fs.readFileSync(
  new URL("../server/postgres/schema.sql", import.meta.url),
  "utf8",
);
const hardening = fs.readFileSync(
  new URL("../server/postgres/hardening.sql", import.meta.url),
  "utf8",
);

export async function withDatabase(
  work: (pool: pg.Pool, store: PostgresStore) => Promise<void>,
) {
  const name = "cash_diet_test_" + randomUUID().replaceAll("-", "");
  const admin = new pg.Client({
    connectionString: adminUrl.toString(),
    ssl: false,
  });
  await admin.connect();
  let created = false;
  let pool: pg.Pool | undefined;
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
    created = true;
    const target = new URL(adminUrl.toString());
    target.pathname = "/" + name;
    pool = new pg.Pool({
      connectionString: target.toString(),
      ssl: false,
      max: 5,
    });
    await pool.query(schema);
    await pool.query(hardening); // patch also works on fresh schema and is idempotent
    await pool.query(hardening);
    const store = new PostgresStore(pool);
    await work(pool, store);
  } finally {
    if (pool) await pool.end();
    try {
      if (created) await admin.query(`DROP DATABASE "${name}"`);
    } finally {
      await admin.end();
    }
  }
}
