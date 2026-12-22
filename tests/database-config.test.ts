import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig } from "../server/config";
import { createPostgresPool } from "../server/postgres/pool";

test("SQLite is the default database and PostgreSQL is not silently selected", () => {
  assert.equal(loadConfig({}).dbDriver, "sqlite");
  assert.equal(
    loadConfig({ DB_DRIVER: "postgres", NODE_ENV: "development" }).dbDriver,
    "postgres",
  );
  assert.throws(() => loadConfig({ DB_DRIVER: "postgre" }), /DB_DRIVER/);
});

test("Production cannot enable PostgreSQL or skip email verification", () => {
  assert.throws(
    () => loadConfig({ NODE_ENV: "production", DB_DRIVER: "postgres" }),
    /production mode/,
  );
  assert.throws(
    () =>
      loadConfig({
        NODE_ENV: "production",
        LOCAL_SKIP_EMAIL_VERIFICATION: "true",
      }),
    /local development/,
  );
  assert.throws(
    () => loadConfig({ LOCAL_SKIP_EMAIL_VERIFICATION: "true" }),
    /local development/,
  );
  assert.equal(
    loadConfig({
      NODE_ENV: "development",
      LOCAL_SKIP_EMAIL_VERIFICATION: "true",
    }).localSkipEmailVerification,
    true,
  );
});

test("Connection URI cannot override certificate validation", () => {
  assert.throws(() => createPostgresPool({}), /DATABASE_URL/);
  assert.throws(
    () => createPostgresPool({ DATABASE_URL: "https://example.test" }),
    /PostgreSQL connection URI/,
  );
  for (const query of [
    "sslmode=disable",
    "sslmode=no-verify",
    "sslcert=path",
    "uselibpqcompat=true",
    "sslrootcert=path",
    "host=other.example.test",
  ]) {
    assert.throws(
      () =>
        createPostgresPool({
          DATABASE_URL: "postgresql://user@example.test/db?" + query,
        }),
      /Remove connection URI parameters/,
    );
  }
});
