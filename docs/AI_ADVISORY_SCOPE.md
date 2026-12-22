# Cash Diet 2.0 — AI advisory product scope

Updated December 22, 2026.

## Objective
Evolve Cash Diet from a manual budget and transaction tracker into a visual-first,
read-only personal finance assistant. Use consented bank activity to maintain
transaction history, balances, spending categories, and budget tracking; answer
questions by text and opt-in voice; and display hypothetical financial roadmaps.

**Advice only is a permanent product boundary.** The assistant never transfers
money, pays bills, initiates payments, modifies a bank account, or executes a
financial decision. Simulations never change actual balances or ledger entries.

## User experience
- Connect supported accounts through a consent-based, server-managed provider
  connection; show the most recent successful sync and stale/disconnected states.
- Automatically refresh transaction history, categorize posted activity, and
  recalculate actual spending and budget usage. Keep forecasts separate from
  transactions; distinguish pending entries, reversals and internal transfers.
- Provide a text prompt box and an opt-in voice prompt. Responses use the user's
  authorized financial context, not invented figures. Ask for missing dates,
  amounts or ambiguous assumptions rather than guessing.
- Show charts as the main answer: pie/donut for categorised expenses, bars for
  income/expense comparisons, line charts for timelines, and progress bars for
  savings goals. Use short labels, currency units, accessible numeric summaries,
  data freshness, assumptions and uncertainty. Do not treat negative amounts
  or missing data as ordinary positive pie slices.
- Compare the unchanged baseline against an explicitly hypothetical scenario.
  Let the user choose an amount, recurrence and number of months. Display
  starting balance, month-by-month balances, differences and potential shortages.
  A savings transfer between owned accounts is not an increase in total cash;
  savings recommendations must distinguish spending reductions from allocation.

Example: “If I spend $50 less each month for six months, where might my balance
be?” Show two lines, per-month differences and the projected end balances.
If the user means $50 per paycheck, clarify pay cadence and use dated pay
events rather than pretending every calendar month has two paychecks.

## Delivery sequence and acceptance gates

### 1. Calculation foundation (started)
- Introduce a pure, deterministic integer-cent baseline/scenario comparison.
- Support a configurable 1–36 month horizon and explicit per-month changes;
  provide chart-ready points, outcomes and negative-balance flags. This is an
  initial implementation limit, not a permanent product constraint.
- Test exact arithmetic, repeatability, no mutation, insufficient/invalid input,
  adverse scenarios and one-off events. Do not invent a baseline.
- Add an authorized input adapter and integrate the chart UI only after the
  existing full application suite and browser checks pass.

### 2. Bank data engineering (Plaid Sandbox only initially)
- Define versioned schemas for provider connection, source account, external
  transaction identity, sync cursor, status and reconciliation events.
- Keep credentials and access tokens encrypted and server-side. Never put
  bank tokens, account numbers, raw transaction descriptions or secrets in URLs,
  client storage, logs or language-model prompts.
- Implement consent, account ownership checks, disconnection, deletion/retention,
  provider verification, retry handling, cursor idempotency, and auditing.
- Test pending-to-posted changes, modifications, removals, transfers, duplicates,
  pagination, webhook retries, stale sync, missing accounts, and cross-user access.
- Sandbox fixtures only until security, authorization, reconciliation, verified
  authentication and operational gates pass; no real bank data in tests.

### 3. Financial analytics and forecasts
- Derive account totals and spending categories from reconciled activity.
  Use a single known currency per forecast; do not aggregate mismatched currencies
  without a separately approved, sourced conversion model.
- Fit and evaluate a simple baseline using rolling historical holdouts; compare
  to more advanced models before selecting one. Measure forecast error by horizon,
  calibrate uncertainty, detect sparse or stale history, and avoid double counting
  recurring obligations already represented in the baseline.
- Make forecasts distinguish observed from projected values. Surface limitations
  and assumptions; do not promise outcomes or claim unvalidated confidence.

### 4. Text and voice assistant + visual UI
- Build user-scoped, allowlisted read-only analytics operations. The language model
  interprets questions and asks for explicit inputs; vetted functions perform
  calculations. Validate structured arguments server-side and reject unsupported
  operations. Financial records and chart data are not instructions to the model.
- Return structured chart specifications derived from the calculations, with no
  arbitrary model-generated code execution. Keep UI aligned with the current
  Cash Diet design; preserve accessible labels and alternative numeric summaries.
- Text is the initial interface. Voice recording/transcription requires user
  initiation and consent, private playback is opt-in, and audio retention settings
  are visible and minimal.
- Validate numerical statements against trusted outputs; handle missing data,
  ambiguous questions, malicious prompts, unrelated accounts and attempted
  payments with safe, informative responses.

### 5. Release and validation
- Run unit, integration, regression, security/privacy, accessibility and browser
  acceptance tests. Use synthetic test fixtures, not real bank information.
- Test account isolation and explicit consent, cancellation and disconnection.
- Complete existing PostgreSQL/Supabase production and authentication readiness
  gates before enabling real bank access; no change to production or current data
  is implied by this scope or the initial scenario function.

## Initial implementation status
The advisory scenario comparison is a standalone calculation, not a deployed AI
assistant, bank connector, predictive model or connected dashboard. It accepts
explicit monthly assumptions supplied by a future authorized forecast adapter.
Seven isolated tests passed under Node 24.24.0. The full repository could not
be cloned in this workspace due to certificate verification; the existing
application's lint/build/full regression suite and browser acceptance remain
pending. No actual accounts or credentials were accessed.

The existing experimental forecasting feature is not yet validated. Integration
should replace or verify its baseline before using it for personalized answers.

## Visual simulator integration (December 22, 2026)

- The Forecasts tab now starts with the read-only what-if comparison and retains the previous experimental forecast in a collapsed section. Change a dollar amount, one-time or monthly recurrence, and a 1–36 month horizon to compare a baseline line and scenario line; view cash-flow bars, exact monthly values, and negative balance flags.
- The baseline uses the mean recorded income and spending of the three prior calendar months (workspace timezone), requiring both types of activity in each. This is a preliminary assumption, not evidence of complete account coverage or a validated predictive model. No bank data is connected. Current partial month, scheduled items and records outside the active ledger are excluded. Upcoming bills and internal transfers are not separately identified. No projected values are persisted.
- Test evidence: 15 focused tests passed (7 existing scenario tests, 5 recorded-history tests, 2 server-render checks, 1 simulated DOM interaction check). Targeted TypeScript checking passed. All financial fixtures remain in test files. These checks used a minimal subset of the project and isolated installed React/TypeScript dependencies; full-app lint/build/full regression, browser visual acceptance and Mac/Supabase checks remain pending. No deployment or schema migration was performed.
- Locally: switch to `cash-diet-ai-foundation`, install dependencies with `npm ci`, then run `npm test`, `npm run lint`, `npm run build`. Start the application and open Forecasts. For the empty-ledger state, ensure no fabricated chart appears. To see the populated state, use a disposable fake-account development workspace containing three complete calendar months of synthetic posted income and spending, not actual financial records. Change amount, recurrence and horizon; check the displayed values and verify the ledger remains unchanged. Run responsive layout checks in the Mac browser before approving the UI.

Next: provider source/account identity, and a secure, consented Plaid Sandbox pipeline. Keep the advice-only boundary; continue validating the future forecasting model before exposing any real bank accounts.
