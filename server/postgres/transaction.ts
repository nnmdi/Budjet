import type { LedgerClient } from "./ledger-store";

export interface TransactionClient extends LedgerClient {
  release(error?: Error | boolean): void;
}
export interface TransactionPool {
  connect(): Promise<TransactionClient>;
}

// All ledger mutations must use a single checked-out connection.
export async function inTransaction<T>(
  pool: TransactionPool,
  work: (client: LedgerClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    await client.query(
      "SET LOCAL statement_timeout = '30s'; SET LOCAL lock_timeout = '15s'",
    );
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}
