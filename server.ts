import "dotenv/config";
import path from "node:path";
import { Store } from "./server/store";
import { PostgresStore } from "./server/postgres/store";
import { createPostgresPool } from "./server/postgres/pool";
import { createApp } from "./server/app";
import { createAssistantModel } from "./server/assistant";
import { createMailer } from "./server/mail";
import { loadConfig } from "./server/config";
import express from "express";
async function start() {
  const config = loadConfig();
  const mailer = createMailer();
  const usePostgres = config.dbDriver === "postgres";

  const store = usePostgres
    ? new PostgresStore(createPostgresPool())
    : new Store(path.join(config.dataDir, "cash-diet.sqlite"));

  try {
    if (!(await store.ready()))
      throw new Error("Database readiness check failed.");
  } catch (error) {
    await store.close();
    throw error;
  }

  console.log(
    JSON.stringify({
      event: "database_connected",
      driver: usePostgres ? "postgres" : "sqlite",
    }),
  );
  const app = createApp(store, {
    ...config,
    mailer,
    assistantModel: createAssistantModel(),
    log: (event) => console.log(JSON.stringify(event)),
  });
  if (config.trustProxy) app.set("trust proxy", 1);
  if (!config.production) {
    const { createServer } = await import("vite");
    app.use(
      (await createServer({ server: { middlewareMode: true }, appType: "spa" }))
        .middlewares,
    );
  } else {
    const dist = path.resolve("dist");
    app.use(express.static(dist));
    app.get("*", (_req, res) => res.sendFile(path.join(dist, "index.html")));
  }
  const server = app.listen(
    config.port,
    usePostgres || config.localSkipEmailVerification ? "127.0.0.1" : "0.0.0.0",
    () =>
      console.log(
        JSON.stringify({ event: "server_started", port: config.port }),
      ),
  );
  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  let closing = false;
  const shutdown = () => {
    if (closing) return;
    closing = true;
    const deadline = setTimeout(() => process.exit(1), 15000);
    deadline.unref();
    server.close(async () => {
      await app.locals.drainEmail();
      await store.close();
      clearTimeout(deadline);
      process.exit(0);
    });
    server.closeIdleConnections();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
start().catch((error) => {
  console.error(
    JSON.stringify({
      event: "startup_failed",
      message:
        "Check application configuration, certificate, database schema and connectivity.",
    }),
  );
  process.exitCode = 1;
});
