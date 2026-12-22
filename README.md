# Cash Diet

A personal finance app for budgets, transactions, recurring bills, CSV statements, and what-if cashflow scenarios. Built with React 19, TypeScript, Vite, Tailwind CSS, Express, SQLite, and an opt-in PostgreSQL development adapter.

The ledger derives balances from opening balances and posted transactions using cent-based arithmetic. Future entries stay scheduled until due. Imports, deletion across budgets, and full undo/redo use the same ledger rules on the client and server.

## Two ways to use it

- **GitHub Pages:** browser-only local profiles with full JSON backup/restore. Profiles have no passwords or access protection and stay in that browser.
- **Hosted backend:** email-verified server accounts with password recovery, salted password hashes, HttpOnly sessions, durable SQLite records, and authenticated private rooms. Requires HTTPS and a persistent data volume in production.

The repository remains `nnmdi/Budjet` and the Pages path remains `/Budjet/`; Cash Diet is the application name. Existing personal data migrates using the same profile email and origin. Old local passwords do not become server credentials.

## Development

Requires Node 22.16 or later.

```bash
git clone https://github.com/nnmdi/Budjet.git cash-diet
cd cash-diet
npm ci
npm run dev
```

Open `http://localhost:3000`. Development data lives in the git-ignored `data/` directory.

```bash
npm test
npm run lint
npm run build
NODE_ENV=production APP_URL=https://your-real-origin DATA_DIR=/private/persistent/cash-diet npm start
```

Production requires an HTTPS origin and persistent DATA_DIR. See [ledger, migration, security, deployment, and backup details](docs/LEDGER_AND_SECURITY.md) before deploying. Email verification and password recovery are implemented. The Docker image, Railway configuration, and automated production checks are ready; actual hosting, verified email delivery, and operational checks must pass before real banking. Follow the [production runbook](docs/PRODUCTION.md).

## Optional PostgreSQL local development

SQLite remains the default. PostgreSQL is available only for local development and is not enabled for production deployments. Use a separate development database, never production data.

1. For a new empty database, run `server/postgres/schema.sql` once. For an existing Cash Diet development database, review `server/postgres/hardening.sql` and back up before applying it; do not rerun the full schema.
2. Copy `.env.example` to `.env` if needed (do not overwrite an existing file). Set `DB_DRIVER=postgres`, `DATABASE_URL` to your project's session-pooler PostgreSQL URI, and `DATABASE_CA_FILE` to the downloaded database CA certificate. The default path is `certs/prod-ca-2021.crt`. Keep secrets and certificates local; they are not included in the ZIP or repo.
3. Run `NODE_ENV=development npm run dev` and open `http://localhost:3000`. A local file outbox stores development verification and reset messages in `data/mail/` rather than sending real mail.
4. For temporary fake-account testing only, use `NODE_ENV=development DB_DRIVER=postgres LOCAL_SKIP_EMAIL_VERIFICATION=true npm run dev`. The server binds to loopback; leave this flag false otherwise.
5. For automated PostgreSQL tests, use a disposable **local** PostgreSQL server, not Supabase: see [architecture review](docs/ARCHITECTURE_REVIEW.md). Never use real banking data in this test suite.

### Phase 5 validation

- `npm test`, `npm run lint`, and `npm run build` validate the normal application.
- `npm run test:postgres` runs integration and live loopback HTTP tests on a disposable PostgreSQL server.
- `npm run test:postgres:tls` creates a disposable local TLS-enabled PostgreSQL cluster; requires PostgreSQL 17 command-line binaries and OpenSSL on PATH.
- `npm run bench:postgres` measures one-edit persistence for 1k/10k/50k transactions using a disposable PostgreSQL server. It never uses the application's DATABASE_URL.

[Phase 5 validation and benchmark evidence](docs/PHASE_5_VALIDATION.md) explains prerequisites, raw results, limitations and the remaining Mac/Supabase/GitHub acceptance steps.

The [relational design](docs/RELATIONAL_DESIGN.md) describes the schema, and the [Phase 4.5 architecture review](docs/ARCHITECTURE_REVIEW.md) records improvements, verified behavior and the remaining roadmap.

## GitHub Pages

`npm run build:pages` builds the static site. The **Publish Cash Diet to GitHub Pages** workflow tests, type-checks, builds, and deploys pushes to main. Enable **Settings → Pages → Source → GitHub Actions**.

Site: `https://nnmdi.github.io/Budjet/`. Leave VITE_API_BASE_URL empty for local profiles, or configure a real HTTPS account API and its credentialed CORS/cookie settings as described in the deployment guide. No secrets belong in VITE variables.

Forecasts are experimental, not validated predictions. JSON export is a complete ledger backup; CSV is a transaction interchange format. There is no Plaid or separate FastAPI implementation in this repository. The [original review](docs/CASH_DIET_REVIEW.md) documents the baseline issues; the update guide describes what has changed and what remains.

### Phase 6 — Light-first interface

See [Phase 6 interface redesign and Mac acceptance checks](docs/PHASE_6_UI.md).

### AI advisory foundation

See the [updated AI advisory scope and acceptance gates](docs/AI_ADVISORY_SCOPE.md). Cash Diet's revised goal is a read-only, visual-first assistant using consented bank data, text and voice prompts, and hypothetical financial forecasts. The initial scenario comparison is an isolated calculation; Plaid, AI, and the chart UI are not yet connected. No bank operations or automatic money movement are in scope.

Run the isolated scenario tests with `node --import tsx --test tests/advisoryScenario.test.ts` after installing dependencies. Run the normal application checks before integration.
