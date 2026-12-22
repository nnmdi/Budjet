# Cash Diet 2.0 — Phase 5 validation

**Date:** December 21, 2026  
**Starting point:** the saved Phase 4.5 reviewed source archive.  
**Scope:** isolated development copy; GitHub, the user's Mac project and Supabase were not modified or accessed. All test databases, email messages, temporary certificates and credentials were generated locally and discarded; only test code and aggregate benchmark evidence are included.

## Automated validation

| Check | Result |
| --- | --- |
| Fresh locked dependency installation | Passed |
| TypeScript | Passed |
| Default application regression tests | 74 passed / 0 failed |
| Live PostgreSQL integration suite | 5 passed / 0 failed |
| Dedicated local TLS/startup suite | 2 passed / 0 failed |
| Production bundle build | Passed |
| npm dependency audit | 0 reported vulnerabilities at time of execution |

**81 passing tests across the three suites.** The PostgreSQL integration suite exercises registration, verification, concurrent resets and writes, membership revocation, migration/reconciliation/rollback and physical persistence. The new loopback HTTP test exercises actual Express routes connected to PostgreSQL: unauthenticated access, a verified account, a second isolated account, saving and retrieving 10,000 transactions, stale revision rejection, oversized body rejection without modifying stored records, private rooms, invitations, revocation and logout.

The TLS suite uses the real application's pool factory and actual development entry point. A certificate signed by a temporary trusted CA succeeds and reports TLS; an untrusted CA and wrong hostname both fail. Actual server startup over the verified database connection serves the Vite frontend, passes readiness, denies unauthenticated workspace access and shuts down cleanly. The certificate is valid only for localhost, and all keys are temporary. No production SSL settings are disabled.

The build succeeds but still reports a large JavaScript chunk; code splitting is deferred. The 10 MiB request-size limit deliberately rejects oversized snapshots. The 50,000-row benchmark checks the database persistence primitive, not compatibility of every possible 50,000-transaction snapshot with the HTTP payload limit.

## SQL performance benchmark

The same synthetic snapshot (five budgets, no bills) is used for both implementations. Each measured operation edits the description of one transaction at a fixed index. The baseline is the original full-delete and per-row insert implementation from the uploaded pre-review code, preserved **only in the benchmark**. The current implementation uses the Phase 4.5 batched, change-aware synchronization.

| Transactions | Legacy p50 | Current p50 | Speedup | Legacy p95 | Current p95 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 157.01 ms | 21.04 ms | 7.46× | 209.72 ms | 29.26 ms |
| 10,000 | 1,541.79 ms | 160.30 ms | 9.62× | 1,723.97 ms | 180.93 ms |
| 50,000 | 6,623.43 ms | 832.12 ms | 7.96× | 7,144.52 ms | 991.76 ms |

| Transactions | Legacy query calls | Current query calls | Reduction | Legacy rows rewritten | Current transaction rows rewritten |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 1,012 | 13 | 98.72% | 1,000 | 1 |
| 10,000 | 10,012 | 22 | 99.78% | 10,000 | 1 |
| 50,000 | 50,012 | 62 | 99.88% | 50,000 | 1 |

**Method:** PostgreSQL 17.12, Node 24.24.0, Linux x64, local TCP loopback, fsync and synchronous_commit on. Each size had one warm-up per method and eight measured trials per method, alternating execution order. Timing includes connection checkout, transaction BEGIN/settings/COMMIT, domain normalization/mapping, and SQL persistence. It excludes seed creation, verification, HTTP transport and read-back. Query counts are client query calls, including transaction-control calls (not the count of all SQL statements executed internally by PostgreSQL). Physical transaction-row rewrites are measured by comparing PostgreSQL row-version identifiers (xmin) before/after each write; all runs independently checked the reconstructed ledger and revision for correctness.

The p50 and p95 use the nearest-rank convention; with eight samples, p95 is the highest observed latency. These are controlled descriptive local measurements, not a statistically robust service-level latency estimate or production performance guarantee. Current saves still receive and inspect full snapshots; they do not implement a delta-only network API. Real Supabase network overhead, pooler behavior, concurrent production workloads and HTTP body sizes must be tested separately.

### Query plan inspection

A scoped per-day net transaction rollup covered one budget and a one-month date range. EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) showed use of the existing composite `transactions_budget_date` index at all three sizes: ordinary Index Scan for 1k/10k, Bitmap Index Scan and Bitmap Heap Scan for 50k. Observed server execution times were 0.044, 0.171 and 0.651 ms respectively. This is one example query and not a benchmark of every query in the application.

Raw measured samples, settings, and plans are kept in [phase5-postgres.json](benchmarks/phase5-postgres.json).

## Reproduce (test environment only)

```bash
npm ci
npm run lint
npm test
npm run build
```

Use a dedicated loopback PostgreSQL 17 test server with permission to create disposable databases. Set the dedicated `CASH_DIET_TEST_DATABASE_URL` to its `postgres` administrative database; never use the application's real database URI or a port forwarded to Supabase. The shared harness validates loopback URL and database name, creates fresh random database names, and drops only its own databases afterward. Run:

```bash
NODE_ENV=test LOCAL_SKIP_EMAIL_VERIFICATION=false npm run test:postgres
NODE_ENV=test LOCAL_SKIP_EMAIL_VERIFICATION=false npm run --silent bench:postgres > benchmark-results.json
```

For the independent TLS/startup test, install PostgreSQL 17 (initdb and pg_ctl) and OpenSSL on your PATH and run:

```bash
npm run test:postgres:tls
```

The shell harness starts its own loopback cluster with a temporary CA, unrelated untrusted CA and localhost-only server certificate; it stops and deletes the cluster and keys on exit. Run as a non-root user. No existing database is used. The updated GitHub workflow runs normal regression, typechecking, build and PostgreSQL integration tests on a PostgreSQL 17 service; a manual workflow-dispatch option runs the benchmark and attaches its JSON results. The workflow has not yet been executed on GitHub.

## Remaining acceptance checklist — not yet executed

- [ ] Extract the reviewed Phase 5 ZIP into a new folder on the Mac (do not overwrite the original working folder). Retain the existing .env and CA certificate locally; never upload or commit them. Install locked packages in the new folder.
- [ ] Verify the intended development Supabase connection with a read-only readiness check, using its real CA and explicit development settings. Do not rerun schema.sql on an existing database. Review and back up before applying the optional hardening patch if it has not been applied.
- [ ] Open the local app and confirm the current test account, budgets, transaction persistence and shared-room behavior. Use a dedicated test account or empty test workspace, not real financial records. Do not enable skip-email verification for actual users.
- [ ] Review the diff against the cash-diet-v2 GitHub branch, commit source changes only and run the new CI workflow. Keep main and production unchanged until acceptance succeeds.
- [ ] Rehearse backup and restore, define versioned schema migrations, least-privilege runtime role and production email delivery before enabling production PostgreSQL.

## Next priority after local acceptance

Implement account-scoped CSV ingestion and SQL analytics: import batch identity, transaction lineage, data-quality checks, deduplication, validation and reconciliation, monthly category totals and running balances. This is directly relevant to the data engineering portfolio. The redesign, text-to-speech and Plaid integration have not been started in this phase.
