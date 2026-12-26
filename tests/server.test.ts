import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { EventEmitter } from "node:events";
import { createMocks } from "node-mocks-http";
import { Store } from "../server/store";
import { createApp } from "../server/app";
import {
  addTransactions,
  createBudget,
  emptyLedger,
} from "../src/domain/ledger";
const password = "test-password-12345";
const account = async (store: Store, email = "a@example.test") => {
  const user = await store.register(email, "Test", password);
  const link = store.issueEmailToken(email, "verify")!;
  await store.verifyEmail(link.token, password);
  return user;
};
test("server stores salted password hashes and authenticates correctly", async () => {
  const s = new Store(":memory:");
  const user = await account(s);
  const raw = s.db.prepare("SELECT password FROM users").get() as any;
  assert.ok(!raw.password.includes(password));
  assert.equal((await s.login(user.email, password)).id, user.id);
  await assert.rejects(() => s.login(user.email, "wrong"));
  await assert.rejects(() => account(s));
  s.close();
});
test("sessions are opaque, hashed, expiring and revocable", async () => {
  const s = new Store(":memory:");
  const user = await account(s);
  const token = s.session(user.id);
  const stored = s.db.prepare("SELECT hash FROM sessions").get() as any;
  assert.notEqual(stored.hash, token);
  assert.equal(s.user(token).id, user.id);
  s.logout(token);
  assert.throws(() => s.user(token));
  const expired = s.session(user.id);
  s.db.prepare("UPDATE sessions SET expires=0").run();
  assert.throws(() => s.user(expired));
  s.close();
});
test("personal data is isolated and invalid saves are atomic", async () => {
  const s = new Store(":memory:");
  const a = await account(s),
    b = await account(s, "b@example.test");
  const key = `personal:${a.id}`;
  assert.throws(() => s.read(key, b.id));
  const before = s.read(key, a.id);
  assert.throws(() => s.write(key, a.id, {} as any, before.version));
  assert.deepEqual(s.read(key, a.id), before);
  s.close();
});
test("stale writes cannot overwrite a newer ledger", async () => {
  const s = new Store(":memory:");
  const a = await account(s),
    key = `personal:${a.id}`;
  const saved = s.write(
    key,
    a.id,
    createBudget(emptyLedger(), "A", 1000, "a"),
    1,
  );
  assert.equal(saved.version, 2);
  assert.throws(() => s.write(key, a.id, emptyLedger(), 1));
  assert.equal(s.read(key, a.id).ledger.budgets.A.balance, 1000);
  s.close();
});
test("room bootstrap copies a snapshot without double counting; membership required", async () => {
  const s = new Store(":memory:");
  const a = await account(s),
    b = await account(s, "b@example.test");
  const ledger = addTransactions(createBudget(emptyLedger(), "A", 1000, "a"), [
    {
      id: "one",
      budget: "A",
      amount: 100,
      type: "expense",
      date: "2020-01-01",
      description: "Expense",
      recurrence: "one-time",
    },
  ]);
  const room = s.createRoom(a.id, ledger);
  assert.equal(room.ledger.budgets.A.balance, 900);
  assert.throws(() => s.read(room.roomId, b.id));
  assert.throws(() => s.join(room.roomId, b.id, "bad"));
  s.join(room.roomId, b.id, room.invitation.split(".")[1]);
  assert.equal(s.roomsForUser(b.id)[0].id, room.roomId);
  assert.equal(s.read(room.roomId, b.id).ledger.budgets.A.balance, 900);
  s.close();
});
test("owners can rotate invitations and revoke members", async () => {
  const s = new Store(":memory:");
  const a = await account(s),
    b = await account(s, "b@example.test"),
    c = await account(s, "c@example.test");
  const room = s.createRoom(a.id, emptyLedger());
  s.join(room.roomId, b.id, room.invitation.split(".")[1]);
  assert.equal(s.roomsForUser(b.id)[0].id, room.roomId);
  assert.throws(() => s.rotateInvite(room.roomId, b.id));
  s.rotateInvite(room.roomId, a.id);
  assert.throws(() => s.join(room.roomId, c.id, room.invitation.split(".")[1]));
  assert.equal(s.members(room.roomId, a.id)[0].id, b.id);
  assert.throws(() => s.members(room.roomId, b.id));
  s.revoke(room.roomId, a.id, b.id);
  assert.throws(() => s.join(room.roomId, b.id, room.invitation.split(".")[1]));
  assert.throws(() => s.read(room.roomId, b.id));
  s.close();
});
test("SQLite data and sessions survive reopening with private file permissions", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cash-diet-test-")),
    file = path.join(dir, "test.sqlite");
  let s = new Store(file);
  const a = await account(s),
    token = s.session(a.id);
  s.write(
    `personal:${a.id}`,
    a.id,
    createBudget(emptyLedger(), "A", 123.45, "a"),
    1,
  );
  s.close();
  s = new Store(file);
  assert.equal(s.user(token).id, a.id);
  assert.equal(
    s.read(`personal:${a.id}`, a.id).ledger.budgets.A.balance,
    123.45,
  );
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  s.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
async function http(
  app: ReturnType<typeof createApp>,
  method: string,
  url: string,
  body?: any,
  cookie?: string,
  origin = "https://cash.example",
) {
  const { req, res } = createMocks(
    {
      method: method as any,
      url,
      headers: {
        origin,
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(cookie ? { cookie } : {}),
      },
      body,
    },
    { eventEmitter: EventEmitter },
  );
  await new Promise<void>((resolve, reject) => {
    res.on("end", () => resolve());
    (app as any).handle(req as any, res as any, (e: any) =>
      e ? reject(e) : resolve(),
    );
  });
  return {
    status: res._getStatusCode(),
    data: res._getJSONData(),
    cookie: String(res.getHeader("set-cookie") || ""),
  };
}
test("API enforces credentials, CSRF origins and HttpOnly secure sessions without sockets", async () => {
  const mail: { text: string }[] = [];
  const s = new Store(":memory:"),
    app = createApp(s, {
      origin: "https://cash.example",
      production: true,
      mailer: {
        ready: true,
        async send(message) {
          mail.push(message);
        },
      },
    });
  assert.equal((await http(app, "GET", "/api/workspace")).status, 401);
  assert.equal(
    (
      await http(
        app,
        "POST",
        "/api/auth/register",
        { email: "a@example.test", name: "A", password },
        undefined,
        "https://evil.example",
      )
    ).status,
    403,
  );
  const signup = await http(app, "POST", "/api/auth/register", {
    email: "a@example.test",
    name: "A",
    password,
  });
  assert.equal(signup.status, 202);
  assert.equal(signup.cookie, "");
  await app.locals.drainEmail();
  const verification = mail[0].text.match(/#verify-email=([a-f0-9]{64})/)![1];
  assert.equal(
    (
      await http(app, "POST", "/api/auth/verify-email", {
        token: verification,
        password,
      })
    ).status,
    200,
  );
  const login = await http(app, "POST", "/api/auth/login", {
    email: "a@example.test",
    password,
  });
  assert.equal(login.status, 200);
  assert.match(login.cookie, /HttpOnly/);
  assert.match(login.cookie, /Secure/);
  assert.match(login.cookie, /SameSite=Lax/);
  const cookie = login.cookie.split(";")[0];
  assert.equal(
    (await http(app, "GET", "/api/workspace", undefined, cookie)).status,
    200,
  );
  assert.equal(
    (
      await http(
        app,
        "PUT",
        "/api/workspace",
        { ledger: emptyLedger(), version: 1 },
        cookie,
        "https://evil.example",
      )
    ).status,
    403,
  );
  assert.equal(
    (
      await http(
        app,
        "PUT",
        "/api/workspace",
        { ledger: {}, version: 1 },
        cookie,
      )
    ).status,
    400,
  );
  assert.equal(
    (await http(app, "POST", "/api/auth/logout", {}, cookie)).status,
    200,
  );
  assert.equal(
    (await http(app, "GET", "/api/workspace", undefined, cookie)).status,
    401,
  );
  s.close();
});

test("assistant authenticates, isolates personal data, requires model opt-in, and leaves ledger unchanged", async () => {
  const s = new Store(":memory:");
  try {
    const a = await account(s, "assistant-a@example.test");
    const b = await account(s, "assistant-b@example.test");
    const key = `personal:${a.id}`;
    s.write(
      key,
      a.id,
      createBudget(emptyLedger(), "A private budget", 500, "a"),
      1,
    );
    s.write(
      `personal:${b.id}`,
      b.id,
      createBudget(emptyLedger(), "B private budget", 900, "b"),
      1,
    );
    const cookie = `cashdiet_session=${s.session(a.id)}`;
    const before = s.read(key, a.id);
    let calls = 0;
    const app = createApp(s, {
      origin: "https://cash.example",
      assistantModel: async ({ facts, verifiedAnalysis, question }) => {
        calls++;
        assert.equal(facts.balanceCents, 50000);
        assert.ok(!JSON.stringify(facts).includes("B private budget"));
        if (verifiedAnalysis && question === "What if I spend $20?")
          assert.match(verifiedAnalysis, /\$480.00/);
        if (question === "Am I spending more than I earn this month?")
          assert.match(
            verifiedAnalysis!,
            /haven’t recorded any income or spending/,
          );
        return "Fictional model response";
      },
    });
    const question = { question: "balance", useModel: false };
    assert.equal(
      (await http(app, "POST", "/api/assistant/chat", question)).status,
      401,
    );
    assert.equal(
      (
        await http(
          app,
          "POST",
          "/api/assistant/chat",
          question,
          cookie,
          "https://evil.example",
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await http(
          app,
          "POST",
          "/api/assistant/chat",
          { ...question, userId: b.id },
          cookie,
        )
      ).status,
      400,
    );
    const reply = await http(
      app,
      "POST",
      "/api/assistant/chat",
      question,
      cookie,
    );
    assert.equal(reply.status, 200);
    assert.equal(reply.data.mode, "local");
    assert.equal(reply.data.facts.balanceCents, 50000);
    assert.equal(calls, 0);
    const model = await http(
      app,
      "POST",
      "/api/assistant/chat",
      { ...question, useModel: true },
      cookie,
    );
    assert.equal(model.status, 200);
    assert.equal(model.data.mode, "ai");
    assert.equal(calls, 1);
    const projected = await http(
      app,
      "POST",
      "/api/assistant/chat",
      {
        question: "What if I spend $20?",
        useModel: true,
      },
      cookie,
    );
    assert.equal(projected.status, 200);
    assert.equal(projected.data.scenarioKind, "projection");
    assert.equal(
      projected.data.projection.alternatives[0].projectedCents,
      48000,
    );
    assert.match(projected.data.answer, /\$480.00/);
    assert.equal(projected.data.interpretation, "Fictional model response");
    assert.equal(projected.data.mode, "local");
    assert.equal(calls, 2);
    const clarification = await http(
      app,
      "POST",
      "/api/assistant/chat",
      {
        question: "If I save $150 every paycheck by August?",
        useModel: true,
      },
      cookie,
    );
    assert.equal(clarification.data.scenarioKind, "clarification");
    assert.ok(
      clarification.data.choices.some(
        (c: { question: string }) => c.question === "biweekly",
      ),
    );
    assert.equal(calls, 2);
    const starter = await http(
      app,
      "POST",
      "/api/assistant/chat",
      {
        question: "Am I spending more than I earn this month?",
        useModel: true,
      },
      cookie,
    );
    assert.equal(starter.status, 200);
    assert.equal(starter.data.mode, "local");
    assert.match(
      starter.data.answer,
      /haven’t recorded any income or spending/,
    );
    assert.equal(starter.data.interpretation, "Fictional model response");
    assert.equal(calls, 3);
    assert.deepEqual(s.read(key, a.id), before);
    const failingModel = createApp(s, {
      origin: "https://cash.example",
      assistantModel: async () => {
        throw new Error("unavailable");
      },
    });
    const fallback = await http(
      failingModel,
      "POST",
      "/api/assistant/chat",
      {
        question: "What if I spend $20?",
        useModel: true,
      },
      cookie,
    );
    assert.equal(fallback.status, 200);
    assert.equal(
      fallback.data.projection.alternatives[0].projectedCents,
      48000,
    );
    assert.equal(fallback.data.interpretationUnavailable, true);
    const noModel = createApp(s, { origin: "https://cash.example" });
    assert.equal(
      (
        await http(
          noModel,
          "POST",
          "/api/assistant/chat",
          { ...question, useModel: true },
          cookie,
        )
      ).status,
      503,
    );
  } finally {
    s.close();
  }
});

test("multiple budget questions receive separate answers from the same ledger snapshot; model opt-in is honored once", async () => {
  const s = new Store(":memory:");
  try {
    const a = await account(s, "assistant-batch@example.test");
    const key = `personal:${a.id}`;
    const ledger = createBudget(emptyLedger(), "Test budget", 500, "batch");
    ledger.budgets["Test budget"].targetBalance = 1000;
    s.write(key, a.id, ledger, 1);
    const cookie = `cashdiet_session=${s.session(a.id)}`;
    const initial = s.read(key, a.id);
    let calls = 0;
    const app = createApp(s, {
      origin: "https://cash.example",
      assistantModel: async ({ verifiedAnalysis }) => {
        calls++;
        assert.match(
          verifiedAnalysis!,
          /1\. How much money do I currently have/,
        );
        assert.match(
          verifiedAnalysis!,
          /4\. How close am I to reaching my savings goals/,
        );
        return "Brief summary";
      },
    });
    const question = [
      "1. How much money do I currently have?",
      "2. Am I spending more than I earn this month?",
      "3. Where am I spending the most money?",
      "4. How close am I to reaching my savings goals?",
    ].join("\n");
    const local = await http(
      app,
      "POST",
      "/api/assistant/chat",
      { question, useModel: false },
      cookie,
    );
    assert.equal(local.status, 200);
    assert.equal(local.data.batchAnswers.length, 4);
    assert.match(local.data.batchAnswers[0].answer, /\$500.00 recorded/);
    assert.match(local.data.batchAnswers[1].answer, /not enough activity/);
    assert.match(local.data.batchAnswers[2].answer, /No expenses recorded/);
    assert.match(local.data.batchAnswers[3].answer, /\$500.00 remaining/);
    assert.equal(calls, 0);
    const ai = await http(
      app,
      "POST",
      "/api/assistant/chat",
      { question, useModel: true },
      cookie,
    );
    assert.equal(ai.status, 200);
    assert.deepEqual(ai.data.batchAnswers, local.data.batchAnswers);
    assert.equal(ai.data.interpretation, "Brief summary");
    assert.equal(calls, 1);
    const mixed = await http(
      app,
      "POST",
      "/api/assistant/chat",
      {
        question: "What if I spend $20?\nHow much money do I currently have?",
        useModel: false,
      },
      cookie,
    );
    assert.equal(mixed.status, 200);
    assert.match(mixed.data.batchAnswers[0].answer, /on its own/);
    assert.match(mixed.data.batchAnswers[1].answer, /\$500.00 recorded/);
    assert.equal(mixed.data.projection, undefined);
    const many = await http(
      app,
      "POST",
      "/api/assistant/chat",
      {
        question: Array(9).fill("What is my balance?").join("\n"),
        useModel: false,
      },
      cookie,
    );
    assert.equal(many.status, 400);
    assert.deepEqual(s.read(key, a.id), initial);
  } finally {
    s.close();
  }
});

test("real HTTP assistant conversation preserves comparison memory, verified amounts and ledger isolation", async () => {
  const s = new Store(":memory:");
  try {
    const a = await account(s, "assistant-http@example.test");
    const key = `personal:${a.id}`;
    s.write(
      key,
      a.id,
      createBudget(emptyLedger(), "Private savings", 645, "s"),
      1,
    );
    const before = s.read(key, a.id);
    const cookie = `cashdiet_session=${s.session(a.id)}`;
    const modelInputs: string[] = [];
    const app = createApp(s, {
      origin: "https://cash.example",
      assistantModel: async ({ facts, verifiedAnalysis }) => {
        assert.equal(facts.balanceCents, 64500);
        assert.ok(verifiedAnalysis);
        modelInputs.push(verifiedAnalysis);
        return "Example interpretation from a simulated model.";
      },
    });
    const server = app.listen(0, "127.0.0.1");
    try {
      await new Promise<void>((resolve, reject) => {
        server.once("listening", resolve);
        server.once("error", reject);
      });
      const address = server.address();
      assert.ok(address && typeof address !== "string");
      const history: string[] = [];
      const send = async (question: string, useModel = true) => {
        const r = await fetch(
          `http://127.0.0.1:${address.port}/api/assistant/chat`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Origin: "https://cash.example",
              Cookie: cookie,
            },
            body: JSON.stringify({
              question,
              useModel,
              previousQuestions: history.slice(-8),
            }),
            signal: AbortSignal.timeout(5000),
          },
        );
        assert.equal(r.status, 200);
        history.push(question);
        return r.json();
      };
      let r = await send("Compare saving $100 versus $200 every two weeks.");
      assert.equal(r.scenarioKind, "clarification");
      r = await send("starting with $0");
      assert.equal(r.dateChoice.kind, "end");
      r = await send("in 1 month");
      assert.equal(r.dateChoice.kind, "start");
      assert.equal(modelInputs.length, 0);
      r = await send("starting today");
      assert.deepEqual(
        r.projection.alternatives.map((a: any) => a.projectedCents),
        [30000, 60000],
      );
      assert.ok(r.interpretation);
      const beforeEdit = r.projection;
      r = await send("What if I increase the $200 to $250?");
      assert.deepEqual(
        r.projection.alternatives.map((a: any) => a.projectedCents),
        [30000, 75000],
      );
      assert.equal(r.projection.through, beforeEdit.through);
      assert.equal(r.projection.firstOccurrence, beforeEdit.firstOccurrence);
      assert.match(modelInputs[1], /\$750\.00/);
      r = await send("What if I increase that to $275?");
      assert.equal(r.scenarioKind, "clarification");
      assert.equal(modelInputs.length, 2);
      r = await send(r.choices[1].question, false);
      assert.deepEqual(
        r.projection.alternatives.map((a: any) => a.projectedCents),
        [30000, 82500],
      );
      assert.equal(r.interpretation, undefined);
      assert.equal(modelInputs.length, 2);
      // Regression for the complete question that failed in the live Luna UI.
      // No real model calls; the API must calculate authoritative exact cents
      // itself and hand those numbers to the optional interpretation layer.
      history.length = 0;
      modelInputs.length = 0;
      r = await send(
        "Compare saving $100 versus $200 every two weeks for three months, starting from $0.",
      );
      assert.equal(r.scenarioKind, "clarification");
      assert.equal(r.dateChoice.kind, "start");
      assert.equal(modelInputs.length, 0);
      r = await send("100 vs 200");
      assert.equal(r.dateChoice.kind, "start");
      assert.equal(modelInputs.length, 0);
      r = await send("starting today");
      assert.equal(r.scenarioKind, "projection");
      assert.equal(r.projection.openingCents, 0);
      assert.equal(r.projection.occurrences, 7);
      assert.deepEqual(
        r.projection.alternatives.map((a: any) => a.projectedCents),
        [70000, 140000],
      );
      assert.match(modelInputs[0], /\$1,400\.00/);
      r = await send("What if I increase the $200 to $250?");
      assert.deepEqual(
        r.projection.alternatives.map((a: any) => a.projectedCents),
        [70000, 175000],
      );
      assert.match(modelInputs[1], /\$1,750\.00/);
      r = await send("What if I extend that to six months?");
      assert.equal(r.scenarioKind, "projection");
      const days =
        (Date.parse(r.projection.through) -
          Date.parse(r.projection.firstOccurrence)) /
        86400000;
      const occurrences = Math.floor(days / 14) + 1;
      assert.equal(r.projection.occurrences, occurrences);
      assert.deepEqual(
        r.projection.alternatives.map((a: any) => a.projectedCents),
        [10000 * occurrences, 25000 * occurrences],
      );
      assert.equal(modelInputs.length, 3);
      assert.deepEqual(s.read(key, a.id), before);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  } finally {
    s.close();
  }
});

test("optional model quota cannot block verified financial calculations", async () => {
  const s = new Store(":memory:");
  try {
    const a = await account(s, "assistant-quota@example.test");
    const cookie = `cashdiet_session=${s.session(a.id)}`;
    let calls = 0;
    const app = createApp(s, {
      origin: "https://cash.example",
      assistantModel: async () => {
        calls++;
        return "Example interpretation";
      },
    });
    const body = { question: "Can I afford $20?", useModel: true };
    for (let i = 0; i < 10; i++) {
      const r = await http(app, "POST", "/api/assistant/chat", body, cookie);
      assert.equal(r.status, 200);
      assert.ok(r.data.interpretation);
    }
    const r = await http(app, "POST", "/api/assistant/chat", body, cookie);
    assert.equal(r.status, 200);
    assert.equal(r.data.interpretationUnavailable, true);
    assert.equal(r.data.projection.alternatives[0].projectedCents, -2000);
    assert.equal(calls, 10);
    const chat = await http(
      app,
      "POST",
      "/api/assistant/chat",
      { question: "Explain credit cards", useModel: true },
      cookie,
    );
    assert.equal(chat.status, 429);
    assert.equal(calls, 10);
  } finally {
    s.close();
  }
});
