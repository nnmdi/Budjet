# Engineering quality sprint — December 25, 2026

Development branch only. This sprint improves existing Cash Diet features;
it is not a production launch, financial advice certification, or bank
integration. Tests use fictional data, temporary SQLite files or disposable
PostgreSQL databases. No fixtures, account secrets, provider keys or personal
financial records are included in finished source.

| Area | Implemented | Remaining acceptance gate |
| --- | --- | --- |
| Database and ingestion | Source-scoped statement matching; versioned row/batch metadata in existing import_key; repeat-import multiplicity; legacy-match review; settings source summary; one normalized, reconciled ledger write | Verify against latest disposable PostgreSQL CI and user-owned staging database; immutable batch audit tables, verified bank identifiers and versioned schema migrations are future work |
| Forecast accuracy | Posted balance, recorded-commitment outlook and independent historical net-change trend; chronological validation vs no-change; MAE, RMSE and validation windows | Evaluate with representative, consented multi-month histories; no claim of real-world predictive accuracy |
| AI intelligence | 24 prior questions, bounded session transcript across navigation, account/workspace isolation; deterministic scenario engine still authoritative | Real-model acceptance and varied natural-language cases; no persistent cross-session or cross-device memory |
| Spending Guard and detection | Future scheduled expenses trigger warning before actual spending reaches 80%; anomaly flags use robust median/MAD based on earlier same-budget purchases | Evaluate precision/recall on labeled real-world data; separate bill forecasting remains explicit |
| Authentication and security | DB readiness requires RLS on all nine tables, no policies, no PUBLIC column/table grants or effective anon/authenticated grants | CI verifies fail-closed cases; review deployed privileges and a least-privilege server role; real email verification/recovery |
| UI and performance | Simpler forecast dashboard, date choices, error metrics and scope labels; compact anomaly review; source summary; vendor chunk split | Real-device browser timing, accessibility and visual acceptance |
| Deployment | Production build and Pages build; local isolated production smoke, preflight and private SQLite backup check; production container workflow also triggers on dev branch | Hosted staging and real email lifecycle, production DB/backup/restore, TLS/domain, secrets, and approval before promotion |

## Forecast evaluation protocol

- The workspace's calendar timezone defines dates. Today is partially observed
  and not used in historical training; current balance does include today's
  posted entries. Scheduled entries are excluded from historical data.
- Use the last 180 calendar days at most, starting no earlier than the first
  recorded activity date. Intervening days without records count as zero net
  change; incomplete financial history can therefore bias the model.
- Estimate daily net change from 30 completed days with at least five nonzero
  days. Estimate the ending balance by adding the mean net change over the
  chosen horizon. No trend is presented with insufficient history.
- Validate in nonoverlapping horizon-length holdout periods with rolling
  30-day training windows, using only earlier data. Show mean absolute error
  (MAE, a typical absolute magnitude of error), root mean squared error (RMSE,
  more sensitive to large errors), and no-change baseline MAE only when three
  or more eligible test periods exist. Long horizons may have insufficient
  held-out periods under a 180-day lookback. These are retrospective errors,
  not confidence intervals or guarantees. The constant-flow fixture has zero
  trend MAE and $70 baseline MAE at seven days; an alternating 30-day regime
  has $600 trend MAE vs $300 baseline MAE. Both are synthetic examples, not
  estimates of typical customer accuracy.
- Recorded commitments use the same recurrence/matching logic as the assistant,
  separately from the trend. They exclude unresolved overdue bills; matching
  same-date, same-budget, same-direction, same-amount entries is heuristic.
  Never add the historical trend to recorded commitments (double-count risk).
- The new forecast view intentionally replaces unvalidated regression and
  synthetic history charts. It does not estimate investment returns or debt
  interest.

## Detection and data quality

A source fingerprint consists of normalized date, direction, exact amount in
cents and normalized description from the input row. The account nickname is
not a verified bank ID. Repeated rows within a file retain multiplicity.
Lineage follows records when they're moved between budgets. Import preview is
compared to the latest workspace before committing. Legacy matches require
explicit user review; they are not silently inferred. No schema migration on
the existing Supabase project is triggered by these imports.

The purchase check uses at least five earlier same-budget purchases, no more
than the last 50 from the visible 180-day window. Same-day transactions do not
train one another. A candidate is flagged when it exceeds the median by at
least $15, the median itself, and three scaled median absolute deviations.
This is a transparent heuristic and flags review candidates, not fraud. The
synthetic tests establish expected behavior, not real-world detection rates.

## Release procedure

1. Run TypeScript, unit/UI tests, both builds and disposable PostgreSQL CI.
2. Review existing Supabase development access controls if readiness now fails;
   inspect policies and grants, and apply the existing reviewed hardening SQL
   only after backing up and confirming it's the intended test database.
   Do not disable RLS or bypass certificate verification to make readiness pass.
   The readiness gate explicitly expects server-only tables, not browser access.
3. Verify external-model behavior with an opted-in test account and test email
   confirmation/reset through a verified sender. Never upload .env or data.
4. Rehearse production preflight, smoke checks, private backups and restore.
   The isolated SQLite rehearsal uses an inert provider key and never sends mail;
   the PostgreSQL production switch remains disabled intentionally.
5. Prepare a dedicated staging environment; provision HTTPS, private secrets,
   least-privilege database access, persistent storage, and a recoverable backup.
   Host availability/cost and production credentials require owner decisions.
6. Promote only after acceptance. Leave the live branch untouched until then.

## Local validation commands

```sh
npm ci
npm run lint
npm test
npm run build:pages
npm run build
# PostgreSQL integration: use explicit disposable loopback database only.
npm run test:postgres
```

GitHub Actions runs integration tests and container checks on the development
branch. No production email provider or OpenAI key is needed for these checks.
