import pg from "pg";
import fs from "node:fs";

export function createPostgresPool(env: NodeJS.ProcessEnv = process.env) {
  const connectionString = env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required");

  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error("DATABASE_URL must be a PostgreSQL connection URI");
  }
  if (!["postgresql:", "postgres:"].includes(url.protocol) || !url.hostname)
    throw new Error("DATABASE_URL must be a PostgreSQL connection URI");

  // pg connection-string SSL settings can override the explicit CA. Accept
  // only sslmode verify-full/require, normalize to our verified TLS settings,
  // and reject any other URI parameters rather than silently weakening TLS.
  for (const [key, value] of url.searchParams) {
    if (key !== "sslmode" || !["verify-full", "require"].includes(value))
      throw new Error(
        "Remove connection URI parameters; TLS is configured by Cash Diet",
      );
  }
  url.search = "";

  const pool = new pg.Pool({
    connectionString: url.toString(),
    ssl: {
      ca: fs.readFileSync(
        env.DATABASE_CA_FILE || "certs/prod-ca-2021.crt",
        "utf8",
      ),
      rejectUnauthorized: true,
    },
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 20000,
  });
  // Idle network failures must not become uncaught EventEmitter errors.
  pool.on("error", () =>
    console.error(JSON.stringify({ event: "database_idle_error" })),
  );
  return pool;
}
