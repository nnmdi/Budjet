// Integration tests ONLY. No fixtures are bundled into the frontend or seeded by the app.
// Requires a disposable loopback PostgreSQL server with CREATE DATABASE permission.
// Every run creates and removes randomly named databases; never uses DATABASE_URL.
import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PostgresStore } from "../server/postgres/store";
import { Store } from "../server/store";
import { readLedger } from "../server/postgres/ledger-store";
import { parseCSV } from "../src/domain/csv";
import {
  detectStatementMapping,
  parseStatement,
  statementTransactions,
  planStatementImport,
  importReport,
  applyStatementImport,
} from "../src/domain/statement-import";
import { migrate } from "../server/postgres/migrate";
import {
  createBudget,
  emptyLedger,
  normalizeLedger,
  type Ledger,
} from "../src/domain/ledger";

import { withDatabase } from "./postgres-harness";
import { createApp } from "../server/app";
import type { Mail } from "../server/mail";
import type { AddressInfo } from "node:net";
const password = "integration-password-12345";

async function account(store: PostgresStore | Store, email: string) {
  const user = await store.register(email, "Fixture", password, "UTC");
  const item = await store.issueEmailToken(email, "verify");
  assert.ok(item);
  await store.verifyEmail(item.token, password);
  return user;
}

function fixture(count = 3): Ledger {
  const ledger = createBudget(
    createBudget(emptyLedger(), "Food", 1000, "food"),
    "Rent",
    2000,
    "rent",
  );
  ledger.timeZone = "UTC";
  ledger.transactions = Array.from({ length: count }, (_, i) => ({
    id: "t" + i,
    budget: i % 2 ? "Rent" : "Food",
    date: i === 2 ? "2099-01-01" : "2020-01-01",
    amount: 1.23,
    type: "expense",
    description: "Fixture " + i,
    recurrence: "one-time",
    ...(i === 1 ? { importKey: "fixture-import" } : {}),
  }));
  ledger.bills = [
    {
      id: "bill1",
      budget: "Food",
      name: "Phone",
      amount: 12.34,
      frequency: "Monthly",
      type: "expense",
      icon: "subscription",
      dueDate: "2099-02-02",
      anchorDate: "2099-01-02",
    },
    {
      id: "bill2",
      name: "Income",
      amount: 50,
      frequency: "Weekly",
      type: "profit",
      icon: "salary",
      dueDate: "2099-02-03",
      anchorDate: "2099-02-03",
    },
  ];
  return normalizeLedger(ledger);
}

test("PostgreSQL schema, authentication, row-level security flags and readiness", async () => {
  await withDatabase(async (pool, store) => {
    assert.equal(await store.ready(), true);
    const user = await store.register(
      "unverified@example.test",
      "Fixture",
      password,
    );
    await assert.rejects(() => store.login(user.email, password), {
      status: 403,
    });
    const item = (await store.issueEmailToken(user.email, "verify"))!;
    await assert.rejects(
      () => store.verifyEmail(item.token, "incorrect-password"),
      { status: 400 },
    );
    await store.verifyEmail(item.token, password);
    await assert.rejects(() => store.verifyEmail(item.token, password));
    const login = await store.login(user.email, password);
    const session = await store.session(login.id, login.authVersion);
    assert.equal((await store.user(session)).id, user.id);
    const reset = (await store.issueEmailToken(user.email, "reset"))!;
    const outcomes = await Promise.allSettled([
      store.resetPassword(reset.token, "replacement-password-1"),
      store.resetPassword(reset.token, "replacement-password-2"),
    ]);
    assert.equal(outcomes.filter((x) => x.status === "fulfilled").length, 1);
    await assert.rejects(() => store.user(session), { status: 401 });
    await assert.rejects(() => store.session(login.id, login.authVersion), {
      status: 401,
    });
    await pool.query("GRANT SELECT ON public.bills TO PUBLIC");
    assert.equal(await store.ready(), false);
    await pool.query("REVOKE SELECT ON public.bills FROM PUBLIC");
    await pool.query("GRANT SELECT (name) ON public.bills TO PUBLIC");
    assert.equal(await store.ready(), false);
    await pool.query("REVOKE SELECT (name) ON public.bills FROM PUBLIC");
    await pool.query(
      "CREATE POLICY unsafe_fixture ON public.bills FOR SELECT USING (true)",
    );
    assert.equal(await store.ready(), false);
    await pool.query("DROP POLICY unsafe_fixture ON public.bills");
    assert.equal(await store.ready(), true);
    await pool.query("ALTER TABLE public.bills DISABLE ROW LEVEL SECURITY");
    assert.equal(await store.ready(), false);
  });
});

test("incremental saves preserve unchanged physical rows, ordering, reparenting and balances", async () => {
  await withDatabase(async (pool, store) => {
    const a = await account(store, "a@example.test");
    const b = await account(store, "b@example.test");
    const id = "personal:" + a.id;
    const original = fixture(1205);
    const first = await store.write(id, a.id, original, 1);
    assert.deepEqual(await store.read(id, a.id), first);
    const previous = await pool.query(
      "SELECT id,xmin::text AS rev FROM transactions WHERE ledger_id=$1",
      [id],
    );
    const changed = structuredClone(original);
    changed.transactions[10].description = "Edited transaction";
    const second = await store.write(id, a.id, changed, 2);
    const updated = await pool.query(
      "SELECT id,xmin::text AS rev FROM transactions WHERE ledger_id=$1",
      [id],
    );
    const before = new Map(previous.rows.map((row) => [row.id, row.rev]));
    assert.deepEqual(
      updated.rows
        .filter((row) => row.rev !== before.get(row.id))
        .map((row) => row.id),
      ["t10"],
    );
    assert.deepEqual(await store.read(id, a.id), second);

    // Rename both stable IDs and swap positions (the unique constraints are immediate).
    const swapped = structuredClone(second.ledger);
    swapped.budgets = {
      Food: { ...swapped.budgets.Rent, name: "Food" },
      Rent: { ...swapped.budgets.Food, name: "Rent" },
    };
    swapped.transactions = swapped.transactions
      .reverse()
      .map((tx) => ({ ...tx, budget: tx.budget === "Rent" ? "Food" : "Rent" }));
    swapped.bills = swapped.bills
      .reverse()
      .map((bill) => ({ ...bill, ...(bill.budget ? { budget: "Rent" } : {}) }));
    const third = await store.write(id, a.id, swapped, 3);
    assert.deepEqual(await store.read(id, a.id), third);

    // Remove one budget while moving its retained transactions/bills to the other.
    const reduced = structuredClone(third.ledger);
    delete reduced.budgets.Rent;
    reduced.transactions = reduced.transactions
      .slice(0, 10)
      .map((tx) => ({ ...tx, budget: "Food" }));
    reduced.bills = reduced.bills.map((bill) => ({
      ...bill,
      ...(bill.budget ? { budget: "Food" } : {}),
    }));
    const fourth = await store.write(id, a.id, reduced, 4);
    assert.deepEqual(await store.read(id, a.id), fourth);
    await assert.rejects(() => store.read(id, b.id), { status: 404 });
    await assert.rejects(() => store.write(id, b.id, reduced, 5), {
      status: 404,
    });
    await assert.rejects(() => store.write(id, a.id, reduced, 4), {
      status: 409,
    });
    await assert.rejects(
      () =>
        pool.query(
          "UPDATE transactions SET budget_id='unknown' WHERE ledger_id=$1",
          [id],
        ),
      { code: "23503" },
    );

    const attempts = await Promise.allSettled([
      store.write(id, a.id, reduced, 5),
      store.write(id, a.id, reduced, 5),
    ]);
    assert.equal(attempts.filter((x) => x.status === "fulfilled").length, 1);
    assert.equal((await store.read(id, a.id)).version, 6);

    // Induce a database failure after sync begins. No partial snapshot/revision may commit.
    await pool.query(
      "ALTER TABLE bills ADD CONSTRAINT integration_failure CHECK(name <> 'Reject this bill')",
    );
    const failing = structuredClone(fourth.ledger);
    failing.transactions = [];
    failing.bills[0].name = "Reject this bill";
    const beforeFailure = await store.read(id, a.id);
    await assert.rejects(() => store.write(id, a.id, failing, 6), {
      code: "23514",
    });
    assert.deepEqual(await store.read(id, a.id), beforeFailure);
  });
});

test("room access is rechecked after a concurrent membership revocation releases the row lock", async () => {
  await withDatabase(async (pool, store) => {
    const a = await account(store, "owner@example.test"),
      b = await account(store, "member@example.test");
    const room = await store.createRoom(a.id, fixture());
    await store.join(room.roomId, b.id, room.invitation.split(".")[1]);
    const revoker = await pool.connect(),
      reader = await pool.connect();
    try {
      await revoker.query("BEGIN");
      await revoker.query("SELECT id FROM ledgers WHERE id=$1 FOR UPDATE", [
        room.roomId,
      ]);
      await revoker.query(
        "DELETE FROM members WHERE ledger_id=$1 AND user_id=$2",
        [room.roomId, b.id],
      );
      await revoker.query("UPDATE ledgers SET invite=NULL WHERE id=$1", [
        room.roomId,
      ]);
      await reader.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      const {
        rows: [readerInfo],
      } = await reader.query("SELECT pg_backend_pid() AS pid");
      const waiting = readLedger(reader, room.roomId, b.id);
      let blocked = false;
      for (let i = 0; i < 100; i++) {
        const {
          rows: [state],
        } = await pool.query(
          "SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1",
          [readerInfo.pid],
        );
        if (state?.wait_event_type === "Lock") {
          blocked = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      await revoker.query("COMMIT");
      assert.equal(await waiting, null);
      assert.equal(blocked, true, "reader must have waited behind revocation");
      await reader.query("COMMIT");
      await assert.rejects(() => store.read(room.roomId, b.id), {
        status: 404,
      });
      assert.equal((await store.read(room.roomId, a.id)).version, 1);
    } finally {
      await revoker.query("ROLLBACK").catch(() => {});
      await reader.query("ROLLBACK").catch(() => {});
      revoker.release();
      reader.release();
    }
  });
});

test("SQLite migration dry-run rolls back; verified commit preserves snapshots and rejects nonempty targets", async () => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "cash-diet-migration-test-"),
  );
  const sourcePath = path.join(directory, "fixture.sqlite");
  const source = new Store(sourcePath);
  try {
    const user = await account(source, "migration@example.test");
    const saved = source.write("personal:" + user.id, user.id, fixture(), 1);
    const member = await account(source, "migration-member@example.test");
    const room = source.createRoom(user.id, fixture());
    source.join(room.roomId, member.id, room.invitation.split(".")[1]);
    source.close();
    await withDatabase(async (pool, store) => {
      const client = await pool.connect();
      try {
        const counts = await migrate(sourcePath, client, new Date(), {
          dryRun: true,
        });
        assert.equal(counts.users, 2);
        assert.equal(counts.transactions, 6);
        assert.equal(
          (await client.query("SELECT count(*) AS n FROM users")).rows[0].n,
          "0",
        );
        await client.query(
          "ALTER TABLE bills ADD CONSTRAINT integration_migration_failure CHECK(name <> 'Phone')",
        );
        await assert.rejects(() => migrate(sourcePath, client), {
          code: "23514",
        });
        for (const table of [
          "users",
          "ledgers",
          "budgets",
          "transactions",
          "bills",
          "members",
        ]) {
          assert.equal(
            (await client.query("SELECT count(*) AS n FROM " + table)).rows[0]
              .n,
            "0",
          );
        }
        await client.query(
          "ALTER TABLE bills DROP CONSTRAINT integration_migration_failure",
        );
        assert.deepEqual(await migrate(sourcePath, client), counts);
        assert.deepEqual(
          await store.read("personal:" + user.id, user.id),
          saved,
        );
        assert.equal(
          (await store.read(room.roomId, member.id)).ledger.transactions.length,
          3,
        );
        assert.equal((await store.login(user.email, password)).id, user.id);
        await assert.rejects(
          () => migrate(sourcePath, client),
          /Target must be empty/,
        );
        assert.equal(
          (await client.query("SELECT count(*) AS n FROM users")).rows[0].n,
          "2",
        );
      } finally {
        client.release();
      }
    });
  } finally {
    try {
      source.close();
    } catch {}
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("HTTP API persists PostgreSQL data, verifies accounts, rejects stale writes and blocks revoked members", async () => {
  await withDatabase(async (_pool, store) => {
    const origin = "http://cashdiet.test";
    const mail: Mail[] = [];
    const app = createApp(store, {
      origin,
      mailer: {
        ready: true,
        async send(message) {
          mail.push(message);
        },
      },
    });
    const server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve, reject) => {
      server.once("listening", resolve);
      server.once("error", reject);
    });
    const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
    const request = async (
      method: string,
      route: string,
      body?: unknown,
      cookie?: string,
      requestOrigin = origin,
    ) => {
      const response = await fetch(base + route, {
        method,
        headers: {
          Origin: requestOrigin,
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(60000),
      });
      return {
        status: response.status,
        data: await response.json(),
        cookie: response.headers.get("set-cookie") || "",
      };
    };
    const login = async (email: string) => {
      const signup = await request("POST", "/api/auth/register", {
        email,
        name: "HTTP fixture",
        password,
        timeZone: "UTC",
      });
      assert.equal(signup.status, 202);
      assert.equal(
        (await request("POST", "/api/auth/login", { email, password })).status,
        403,
      );
      await app.locals.drainEmail();
      const message = mail.find(
        (item) => item.to === email && item.subject.includes("Confirm"),
      );
      assert.ok(message);
      const token = message.text.match(/#verify-email=([a-f0-9]{64})/)?.[1];
      assert.ok(token);
      assert.equal(
        (await request("POST", "/api/auth/verify-email", { token, password }))
          .status,
        200,
      );
      const signedIn = await request("POST", "/api/auth/login", {
        email,
        password,
      });
      assert.equal(signedIn.status, 200);
      assert.match(signedIn.cookie, /HttpOnly/i);
      return {
        cookie: signedIn.cookie.split(";")[0],
        id: signedIn.data.user.id as string,
      };
    };
    try {
      assert.equal((await request("GET", "/api/ready")).status, 200);
      assert.equal((await request("GET", "/api/workspace")).status, 401);
      assert.equal(
        (
          await request(
            "POST",
            "/api/auth/register",
            {},
            undefined,
            "http://untrusted.test",
          )
        ).status,
        403,
      );
      const a = await login("http-owner@example.test"),
        b = await login("http-member@example.test");
      const ledger = fixture(10000);
      const saved = await request(
        "PUT",
        "/api/workspace",
        { ledger, version: 1 },
        a.cookie,
      );
      assert.equal(saved.status, 200);
      assert.equal(saved.data.version, 2);
      assert.equal(saved.data.ledger.transactions.length, 10000);
      const loaded = await request(
        "GET",
        "/api/workspace",
        undefined,
        a.cookie,
      );
      assert.deepEqual(loaded.data, saved.data);
      const separate = await request(
        "GET",
        "/api/workspace",
        undefined,
        b.cookie,
      );
      assert.equal(separate.data.ledger.transactions.length, 0);
      assert.equal(
        (
          await request(
            "PUT",
            "/api/workspace",
            { ledger, version: 1 },
            a.cookie,
          )
        ).status,
        409,
      );
      const oversize = await request(
        "PUT",
        "/api/workspace",
        { ledger: { padding: "x".repeat(10 * 1024 * 1024) }, version: 2 },
        a.cookie,
      );
      assert.equal(oversize.status, 413);
      assert.deepEqual(
        (await request("GET", "/api/workspace", undefined, a.cookie)).data,
        saved.data,
      );
      const room = await request(
        "POST",
        "/api/rooms",
        { ledger: fixture() },
        a.cookie,
      );
      assert.equal(room.status, 200);
      const route = "/api/rooms/" + room.data.roomId;
      assert.equal(
        (await request("GET", route, undefined, b.cookie)).status,
        404,
      );
      assert.equal(
        (
          await request(
            "POST",
            route + "/join",
            { token: room.data.invitation.split(".")[1] },
            b.cookie,
          )
        ).status,
        200,
      );
      assert.equal(
        (await request("GET", route, undefined, b.cookie)).status,
        200,
      );
      assert.equal(
        (await request("DELETE", route + "/members/" + b.id, {}, a.cookie))
          .status,
        200,
      );
      assert.equal(
        (await request("GET", route, undefined, b.cookie)).status,
        404,
      );
      assert.equal(
        (await request("POST", "/api/auth/logout", {}, a.cookie)).status,
        200,
      );
      assert.equal(
        (await request("GET", "/api/workspace", undefined, a.cookie)).status,
        401,
      );
    } finally {
      await app.locals.drainEmail();
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});

test("authenticated assistant reads PostgreSQL personal ledger without changing it", async () => {
  await withDatabase(async (_pool, store) => {
    const a = await account(store, "assistant-pg@example.test");
    const b = await account(store, "assistant-other@example.test");
    const key = `personal:${a.id}`;
    await store.write(
      key,
      a.id,
      createBudget(emptyLedger(), "Personal", 123.45, "a"),
      1,
    );
    await store.write(
      `personal:${b.id}`,
      b.id,
      createBudget(emptyLedger(), "Other", 987.65, "b"),
      1,
    );
    const before = await store.read(key, a.id);
    const login = await store.login(a.email, password);
    const token = await store.session(login.id, login.authVersion);
    const origin = "http://127.0.0.1";
    const app = createApp(store, { origin });
    const server = app.listen(0, "127.0.0.1");
    try {
      await new Promise<void>((resolve) => server.once("listening", resolve));
      const res = await fetch(
        `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/assistant/chat`,
        {
          method: "POST",
          headers: {
            Origin: origin,
            Cookie: `cashdiet_session=${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ question: "balance", useModel: false }),
        },
      );
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.facts.balanceCents, 12345);
      assert.equal(body.mode, "local");
      const projectionResponse = await fetch(
        `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/assistant/chat`,
        {
          method: "POST",
          headers: {
            Origin: origin,
            Cookie: `cashdiet_session=${token}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            question: "What if I spend $23.45?",
            useModel: false,
          }),
        },
      );
      assert.equal(projectionResponse.status, 200);
      const prediction = await projectionResponse.json();
      assert.equal(prediction.scenarioKind, "projection");
      assert.equal(prediction.projection.alternatives[0].projectedCents, 10000);
      assert.deepEqual(await store.read(key, a.id), before);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

test("validated statement import reconciles with independent PostgreSQL counts and cents; replay is idempotent", async () => {
  await withDatabase(async (pool, store) => {
    const user = await account(store, "statement@example.test");
    const id = `personal:${user.id}`;
    const baseline = await store.read(id, user.id);
    const [header, ...records] = parseCSV(
      "Date,Description,Amount,Type,Budget\n2020-01-01,Pay,100.01,Credit,General\n2020-01-02,Coffee,5.25,Debit,General\n2020-01-02,Coffee,5.25,Debit,General\n2099-01-01,Future,10.00,Debit,General",
    );
    const parsed = parseStatement(
      header,
      records,
      detectStatementMapping(header),
      false,
    );
    assert.equal(parsed.issues.length, 0);
    const items = statementTransactions(parsed.rows, (n) => "import-" + n, {
      account: "checking",
      batch: "batch-1",
    });
    const plan = planStatementImport(
      baseline.ledger.transactions,
      items,
      Object.keys(baseline.ledger.budgets),
    );
    const desired = applyStatementImport(
      baseline.ledger,
      items,
      importReport(plan),
    );
    const saved = await store.write(id, user.id, desired, baseline.version);
    const actual = await store.read(id, user.id);
    assert.deepEqual(actual, saved);
    assert.equal(actual.ledger.budgets.General.balance, 89.51);
    const {
      rows: [summary],
    } = await pool.query(
      "SELECT count(*)::int AS count, sum(CASE WHEN type='profit' THEN amount_cents ELSE -amount_cents END)::text AS net, sum(CASE WHEN date <= CURRENT_DATE THEN CASE WHEN type='profit' THEN amount_cents ELSE -amount_cents END ELSE 0 END)::text AS posted FROM transactions WHERE ledger_id=$1",
      [id],
    );
    assert.deepEqual(summary, { count: 4, net: "7951", posted: "8951" });
    const replay = statementTransactions(parsed.rows, (n) => "replay-" + n, {
      account: "checking",
      batch: "batch-2",
    });
    const repeat = planStatementImport(
      actual.ledger.transactions,
      replay,
      Object.keys(actual.ledger.budgets),
    );
    assert.equal(repeat.duplicates.rows, 4);
    assert.equal(repeat.inserted.rows, 0);
    assert.equal(
      applyStatementImport(actual.ledger, replay, importReport(repeat)),
      actual.ledger,
    );
    assert.throws(
      () => applyStatementImport(actual.ledger, replay, importReport(plan)),
      /workspace changed/,
    );
  });
});

test("accounts and allocation transfers survive PostgreSQL round trips and migration reruns", async () => {
  const { setFinancialAccount, transferBudgetFunds, sourceAccountId } =
    await import("../src/domain/ledger");
  const migration = fs.readFileSync(
    new URL(
      "../server/postgres/migrations/001-accounts-allocations.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await withDatabase(async (pool, store) => {
    const user = await account(store, "allocation@example.test");
    const id = "personal:" + user.id;
    let ledger = fixture();
    ledger = setFinancialAccount(ledger, "Checking", 500);
    ledger.transactions[0].accountId = sourceAccountId("Checking");
    ledger = transferBudgetFunds(ledger, "rent", "food", 100, "allocation-id");
    const written = await store.write(id, user.id, ledger, 1);
    assert.deepEqual((await store.read(id, user.id)).ledger, written.ledger);
    assert.equal(
      (
        await pool.query(
          "SELECT COUNT(*)::int n FROM budget_transfers WHERE ledger_id=$1",
          [id],
        )
      ).rows[0].n,
      1,
    );
    assert.equal(
      (
        await pool.query(
          "SELECT account_id FROM transactions WHERE ledger_id=$1 AND id='t0'",
          [id],
        )
      ).rows[0].account_id,
      sourceAccountId("Checking"),
    );
    await pool.query(migration);
    await pool.query(migration);
    assert.equal(await store.ready(), true);
    assert.deepEqual((await store.read(id, user.id)).ledger, written.ledger);
  });
});

test("additive migration preserves a populated pre-accounts schema and backfills tagged source links", async () => {
  const migration = fs.readFileSync(
    new URL(
      "../server/postgres/migrations/001-accounts-allocations.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const { encodeStatementLineage } =
    await import("../src/domain/import-lineage");
  await withDatabase(async (pool, store) => {
    const user = await account(store, "legacy-source@example.test");
    const id = "personal:" + user.id;
    const ledger = fixture();
    ledger.transactions[0].importKey = encodeStatementLineage({
      account: "Checking",
      batch: "legacy",
      record: 2,
      fingerprint: "legacy-row",
    });
    ledger.budgets.Food.openingBalanceCents = 0;
    for (const b of Object.values(ledger.budgets)) delete b.mode;
    ledger.transactions[2].importKey = encodeStatementLineage({
      account: "Checking",
      batch: "legacy",
      record: 3,
      fingerprint: "future-row",
    });
    // Simulate the old relational schema with existing saved records.
    await store.write(id, user.id, normalizeLedger(ledger), 1);
    const before = await store.read(id, user.id);
    await pool.query(
      "ALTER TABLE transactions DROP COLUMN account_id; ALTER TABLE budgets DROP COLUMN mode; DROP TABLE budget_transfers; DROP TABLE financial_accounts;",
    );
    assert.equal(await store.ready(), false);
    await pool.query(migration);
    await pool.query(migration);
    assert.equal(await store.ready(), true);
    const after = await store.read(id, user.id);
    assert.deepEqual(after, before);
    assert.equal(
      (
        await pool.query(
          "SELECT account_id FROM transactions WHERE ledger_id=$1 AND id='t0'",
          [id],
        )
      ).rows[0].account_id,
      "statement:checking",
    );
  });
});
