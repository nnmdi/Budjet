import "dotenv/config";
import fs from "node:fs";
import { createPostgresPool } from "../server/postgres/pool";
import { PostgresStore } from "../server/postgres/store";

async function run() {
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.DB_DRIVER !== "postgres" ||
    !process.argv.includes("--apply")
  )
    throw new Error(
      "Use NODE_ENV=development DB_DRIVER=postgres npm run migrate:accounts -- --apply after backing up the intended development database.",
    );
  const pool = createPostgresPool();
  try {
    const client = await pool.connect();
    try {
      await client.query(
        fs.readFileSync(
          "server/postgres/migrations/001-accounts-allocations.sql",
          "utf8",
        ),
      );
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.release();
    }
    if (!(await new PostgresStore(pool).ready()))
      throw new Error(
        "Migration ran, but database security readiness did not pass.",
      );
    console.log("Accounts and transfers schema ready.");
  } finally {
    await pool.end();
  }
}
run().catch((error) => {
  console.error(
    "Account migration failed:",
    error.code || error.message || "Unknown error",
  );
  process.exitCode = 1;
});
