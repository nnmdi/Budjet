// Requires a disposable TLS-enabled local PostgreSQL server, with a certificate
// valid for DNS:localhost but not the 127.0.0.1 IP. Use scripts/test-postgres-tls.sh.
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createPostgresPool } from "../server/postgres/pool";
import { withDatabase } from "./postgres-harness";

const localUrl = new URL(process.env.CASH_DIET_TEST_DATABASE_URL!);
const trustedCA = process.env.CASH_DIET_TEST_TLS_CA_FILE;
const untrustedCA = process.env.CASH_DIET_TEST_TLS_WRONG_CA_FILE;
if (localUrl.hostname !== "localhost" || !trustedCA || !untrustedCA)
  throw new Error("Run the disposable TLS test harness");
const tlsEnv = {
  DATABASE_URL: localUrl.toString(),
  DATABASE_CA_FILE: trustedCA,
};
test("application pool accepts a valid PostgreSQL TLS certificate and rejects wrong trust/hostname", async () => {
  const valid = createPostgresPool(tlsEnv);
  try {
    const {
      rows: [row],
    } = await valid.query(
      "SELECT ssl,version FROM pg_stat_ssl WHERE pid=pg_backend_pid()",
    );
    assert.equal(row.ssl, true);
    assert.match(row.version, /^TLSv1\.[23]$/);
  } finally {
    await valid.end();
  }
  const wrongCA = createPostgresPool({
    ...tlsEnv,
    DATABASE_CA_FILE: untrustedCA,
  });
  try {
    await assert.rejects(
      () => wrongCA.query("SELECT 1"),
      (error: any) =>
        [
          "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
          "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
          "SELF_SIGNED_CERT_IN_CHAIN",
          "DEPTH_ZERO_SELF_SIGNED_CERT",
        ].includes(error.code),
    );
  } finally {
    await wrongCA.end();
  }
  const wrongHost = new URL(localUrl.toString());
  wrongHost.hostname = "127.0.0.1";
  const wrong = createPostgresPool({
    ...tlsEnv,
    DATABASE_URL: wrongHost.toString(),
  });
  try {
    await assert.rejects(() => wrong.query("SELECT 1"), {
      code: "ERR_TLS_CERT_ALTNAME_INVALID",
    });
  } finally {
    await wrong.end();
  }
});

test("actual development entry point starts with verified TLS and serves frontend and readiness", async () => {
  await withDatabase(async (pool) => {
    const url = new URL(localUrl.toString());
    const {
      rows: [db],
    } = await pool.query("SELECT current_database() AS database");
    url.pathname = "/" + db.database;
    const reserver = net.createServer();
    await new Promise<void>((resolve, reject) => {
      reserver.once("error", reject);
      reserver.listen(0, "127.0.0.1", resolve);
    });
    const port = (reserver.address() as net.AddressInfo).port;
    await new Promise<void>((resolve, reject) =>
      reserver.close((e) => (e ? reject(e) : resolve())),
    );
    const dataDir = fs.mkdtempSync(
      path.join(os.tmpdir(), "cash-diet-startup-"),
    );
    const base = "http://127.0.0.1:" + port;
    const child = spawn(process.execPath, ["--import", "tsx", "server.ts"], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: "development",
        DB_DRIVER: "postgres",
        DATABASE_URL: url.toString(),
        DATABASE_CA_FILE: trustedCA,
        PORT: String(port),
        APP_URL: base,
        PUBLIC_APP_URL: base,
        DATA_DIR: dataDir,
        MAIL_PROVIDER: "file",
        LOCAL_SKIP_EMAIL_VERIFICATION: "false",
        TRUST_PROXY: "0",
        COOKIE_CROSS_SITE: "false",
        CORS_ORIGINS: "",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    // Drain logs without publishing connection details or local secrets.
    let output = "";
    child.stdout.on("data", (chunk) => {
      output = (output + chunk.toString()).slice(-10000);
    });
    child.stderr.on("data", (chunk) => {
      output = (output + chunk.toString()).slice(-10000);
    });
    const exited = once(child, "exit");
    let completed = false;
    try {
      let ready = false;
      const deadline = Date.now() + 30000;
      while (Date.now() < deadline && child.exitCode === null) {
        try {
          const res = await fetch(base + "/api/ready", {
            signal: AbortSignal.timeout(1000),
          });
          if (res.ok && (await res.json()).ok === true) {
            ready = true;
            break;
          }
        } catch {}
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert.ok(
        ready,
        "Server did not become ready (exit " +
          child.exitCode +
          "). Check TLS and Vite startup.",
      );
      assert.ok(
        output.includes('"driver":"postgres"'),
        "PostgreSQL startup event missing",
      );
      const frontend = await fetch(base, { signal: AbortSignal.timeout(5000) });
      assert.equal(frontend.status, 200);
      assert.match(await frontend.text(), /Cash Diet/i);
      const unauthenticated = await fetch(base + "/api/workspace", {
        signal: AbortSignal.timeout(5000),
      });
      assert.equal(unauthenticated.status, 401);
      completed = true;
    } finally {
      child.kill("SIGTERM");
      const kill = setTimeout(() => child.kill("SIGKILL"), 2000);
      try {
        const [code] = await exited;
        if (completed) assert.equal(code, 0);
      } finally {
        clearTimeout(kill);
        fs.rmSync(dataDir, { recursive: true, force: true });
      }
    }
  });
});
