# Cash Diet — Phase 4.5 architecture review

**Review date:** December 20, 2026  
**Scope:** the sanitized uploaded development copy only. No GitHub, Railway or Supabase writes. No real accounts, bank statements, or credentials accessed.

## 1. Architecture and status

Cash Diet's existing React/TypeScript client and Express API are preserved. SQLite is still the default and the only enabled production database driver. The opt-in PostgreSQL adapter is a development implementation that shares the same domain ledger rules and API contract. All money is represented in integer cents in PostgreSQL; balances are recalculated from an opening balance and posted transactions using the workspace timezone.

| Review area | Result | Remaining gate |
| --- | --- | --- |
| Relational architecture | Nine tables, scoped composite keys, foreign keys, uniqueness, ER diagram | Formal versioned migrations for future schema changes |
| SQL performance | Integrated batched upserts, changed-row synchronization, indexes for common joins and expiry queries | Production-sized benchmarks and EXPLAIN ANALYZE |
| Data pipeline | Read-only SQLite source, transactional batch load, dry-run and independent reconciliation | Approved migration of a real **backup** into a separate empty target |
| Data integrity | Revision conflicts, exact cents, scoped reads/writes and transactional rollback tested | Larger and longer-running workload testing |
| Auth and security | TLS config guarded, loopback-only test registration, RLS initialization and restricted browser role grants, dependency fixes | Dedicated non-owner runtime DB role, verified production email, security review |
| Testing | Existing suite, unit config tests, real local PostgreSQL tests and build | Repeat the suite on the actual Mac/Supabase setup, expand end-to-end coverage |
| Deployment | PostgreSQL CI workflow added; public production remains SQLite | CI run in GitHub, tested backup/restore, monitoring, launch decision |

## 2. Implemented changes

### SQL persistence
- Replaced the previous delete-all/reinsert-each-row save with SQL upserts in batches of up to 1,000 rows. The query uses a fixed list of fields, typed JSON recordsets, and bound parameters.
- SQL compares stored values with the desired values and skips rewriting unchanged rows. Removed child records are deleted; changed names/positions are temporarily staged under the ledger lock, then finalized; removed budgets are deleted last so retained transactions can move to another budget.
- A save is still one atomic transaction and increments its revision. The frontend still sends a snapshot; it is not yet a change-event API. The server still inspects and transfers all relevant snapshot rows, so the improvement concerns query count and physical rewrites, not a claim of constant-time saves.
- Room creation and financial records in migration now use the same batch insertion helper.
- Reads lock the ledger first and check membership in a second READ COMMITTED statement. A reader waiting behind a revoke cannot authorize using a stale membership snapshot. Writes and revocations already serialize through the ledger row.
- Dates are explicitly formatted in ISO year-month-day on reads.

### Migration
- The runner begins the read-only SQLite snapshot before its version, integrity and foreign-key checks.
- Requires an empty PostgreSQL destination, locks its tables, and rolls back on mismatch.
- Compares source row counts, destination row counts, reconstructed full ledgers and independently calculated SQL balances at one fixed date.
- Optional fourth argument `{dryRun:true}` runs the same validation then rolls back. It still locks and writes inside a transaction, so only use it on a disposable empty target, never a live system.
- Existing policy preserves password hashes, sessions and email tokens from the backup. Before a production cutover, decide whether to invalidate all old sessions/recovery links and rehearse that policy. No source or destination was migrated on the user's live project.
- A mismatch in the reconstructed normalized ledger fails the migration rather than silently accepting changed modeled financial fields.

### Security and configuration
- Fresh schema includes RLS enablement, revokes table grants from PUBLIC and available Supabase browser roles (anon/authenticated), and adds indexes for expiry, ownership, membership and bills' budget references.
- `server/postgres/hardening.sql` is an idempotent patch for an existing development schema; it was tested on the local disposable database, not executed against Supabase.
- RLS flags and all nine table names are checked during PostgreSQL readiness. This does not prove every policy, grant, or schema version is correct. The current PostgreSQL admin-style connection may bypass RLS; authorization is enforced by the Express store. A dedicated least-privilege database role and database-side isolation policy review are production gates.
- PostgreSQL connections require a verified CA. URI options that could override TLS configuration are rejected; accepted sslmode hints are replaced with explicit verified TLS settings. No credentials are checked into the copy.
- Database selection rejects invalid values instead of silently falling back. PostgreSQL remains development-only. Explicit local skip-email mode is allowed only under NODE_ENV=development, binds the server to 127.0.0.1, and returns a truthful message on registration. Keep it disabled for real users.
- No forced-major dependency upgrade: npm audit fix updated compatible package resolutions and reported zero vulnerabilities at the time of the audit. Re-run the audit regularly.

## 3. Test evidence and repeatability

Results on the reviewed copy (Node 24.24.0, PostgreSQL 17.12):
- Type checking: passed.
- Default test suite: 74 passed, 0 failed (three additional database-configuration tests).
- PostgreSQL integration suite: four passed, 0 failed.
- Production build: passed; Vite warns the main JavaScript chunk exceeds 500 KB, a future optimization.
- Dependency audit: 0 reported vulnerabilities after six compatible dependency-resolution updates.

Normal commands:

```sh
npm ci
npm run lint
npm test
npm run build
npm audit
```

The PostgreSQL-only suite is separate from the default test suite:
```sh
CASH_DIET_TEST_DATABASE_URL='postgresql://<test-user>:<test-password>@127.0.0.1:5432/postgres' npm run test:postgres
```
Use an independently installed **disposable local PostgreSQL** instance. The runner refuses remote hosts, ignores the application DATABASE_URL, and creates fresh randomly named test databases which it drops afterward. CI uses a temporary PostgreSQL 17 service and a CI-only credential. Fixtures exist solely in `tests/`; no runtime sample rows, CSV fixture, real bank connection, or fake account is seeded by the website.

PostgreSQL tests cover:
1. Registration, explicit verification, wrong password, single-use concurrent reset, session revocation, stale credential version, and RLS readiness.
2. A 1,205-transaction ledger, amount and order preservation, only one physical transaction-row rewrite for one edited transaction, names/positions swapped, child re-parenting, isolation, FK rejection, concurrent stale saves, and atomic rollback after an injected database constraint failure.
3. A real reader blocked behind an uncommitted membership revoke; the revoked reader is denied after commit.
4. A test SQLite database migrated into an empty PostgreSQL database; dry-run leaves zero rows, an injected load failure leaves zero rows, verified commit is lossless for the fixture, shared membership works, and a nonempty target is rejected.

These are local PostgreSQL 17.12 integration tests; they do not establish production Supabase pooler compatibility, throughput, or production email delivery. Run the GitHub workflow and a new local browser smoke test before deploying.

## 4. Remaining backlog, in order

- [x] Phase 5: local automated tests, real PostgreSQL HTTP integration, local TLS server startup and persistence benchmark. See [Phase 5 validation](PHASE_5_VALIDATION.md).
- [ ] Phase 5 remaining external acceptance: run GitHub CI and validate the approved Mac development/Supabase setup; verify SSL and back up before applying the optional hardening patch.
- [ ] Add versioned database migrations and schema-version readiness checks.
- [x] Reproducible SQL performance benchmark at 1k/10k/50k transactions, with p50/p95, query calls, rows rewritten and EXPLAIN ANALYZE. See [Phase 5 validation](PHASE_5_VALIDATION.md). Longer-running workloads, rate-limit lock contention and snapshot transport optimization remain future work.
- [ ] Improve data lineage: imported-file/source account identity, import batch status, timestamp, stable transaction identity, reconciliation and error records. Current import fingerprints preserve legitimate repeated identical purchases; do not put a naive uniqueness constraint on them.
- [ ] Decide explicitly whether to support soft deletion or append-only adjustment/audit history. Current budget deletion cascade is intentional existing UX, not yet auditable financial accounting. Never silently change deletion semantics.
- [ ] Implement advanced SQL analytics (monthly spending by category, running balance, recurring obligations, aggregation/window functions) with API-level authorization and tests.
- [ ] Secure production authentication: verified email delivery, least-privilege PostgreSQL roles, review RLS policies and grants, sessions policy, backups and restore rehearsal, observability. PostgreSQL production mode stays blocked.
- [ ] Predictive analytics: walk-forward forecasts, baseline comparison, anomaly evaluation, clearly labelled estimates.
- [ ] Phase 6: desktop UI white/charcoal with green accents; usability and accessibility.
- [ ] Phase 7: opt-in text-to-speech financial summaries, no private auto-play.
- [ ] Phase 8: desktop manual CSV import across bank accounts; account-scoped dedup, preview, confirmation, rollback.
- [ ] Phase 9: Plaid Sandbox only; validated consent, secure server-side credentials/webhooks, access revocation, and reconciled transaction ingestion before any real connections.
- [ ] Phase 10: production deploy/portfolio documentation and rename GitHub repository/link once the new Pages and API routes are planned.

## 5. Applying the reviewed copy

The provided ZIP is a source-only replacement candidate, not a deployed release. Unzip into its own directory first, keep the original project and `.env`, certificate and data backed up, and compare changes. Do not replace the original data directory or commit secrets. Follow README local development instructions before integrating into the existing branch. Do not apply schema.sql to an existing populated database: use a reviewed incremental patch and avoid altering live data until explicitly approved.
