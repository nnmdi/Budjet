# Phase 6 — Cash Diet interface redesign

The application moves from the forest-dark theme to a light-first, desktop-focused
design. Forest green is reserved for the brand and primary actions, with neutral
white/charcoal surfaces, red expense/critical indicators, and amber warnings.
No external font request is required. The same palette applies to account forms,
workspace navigation, budgets, transaction tables, CSV import, forecasts,
calculator, bills, spending alerts, collaboration and dialogs.

## Changes
- Total posted balance, posted income this month, posted spending this month:
  calculated from the accepted ledger, using its timezone and integer cents.
- Budget cards show actual available balances and goal progress, with a trend
  only for at least two posted entries. An insufficient history state does not
  imply growth or a forecast. Negative balances are labeled explicitly.
- Recent activity renders the ledger's posted/scheduled status rather than
  assigning a status to a merchant's name.
- View All navigates to Budgets; Settings is reachable in the navigation.
  Add Transaction navigates into a budget regardless of the current tab.
- Rounded panels, clearer contrast, focus styles, readable form controls,
  reduced-motion support and responsive layouts. Existing authentication,
  import/export, history/undo, budget, billing and collaboration logic remains.
- A redundant archive button that only displayed a help message was removed;
  ledger records are still retained and can be exported using Export backup.
  Test-only account and ledger fixtures remain in tests, never in app startup.

## Local acceptance on Mac
1. Use the updated development source, preserving the private .env and CA file.
2. Run npm ci, npm run lint, and npm test.
3. Start:
   NODE_ENV=development DB_DRIVER=postgres LOCAL_SKIP_EMAIL_VERIFICATION=true npm run dev
4. Open http://localhost:3000. Verify the sign-in view, dashboard, budget detail,
   expense/income labels, CSV import, spending guard, forecasts, calculator and
   shared-workspace dialog. Test keyboard focus and a narrow viewport.
5. Verify one temporary budget and transaction persist after reload; delete the
   temporary records afterward. Never use the development email bypass in production.

## Validation
Three new UI tests cover the displayed monthly totals and navigation, negative
balances/empty trend states, and actual posting status. The 74 prior application
tests are retained. TypeScript and both build modes are checked. PostgreSQL
integration remains in GitHub Actions; the redesign does not change schema,
credentials, server routes, or persistence mechanisms.

The local browser executable was unavailable in the development workspace, so
visual rendering and macOS Safari/Chrome acceptance remain pending. Build emits
the existing non-blocking Vite chunk-size warning. No production deployment or
database migration is included in this phase.

## Design refinement — editorial finance workspace

The refinement replaces the basic light theme with warm ivory (#F7F5F0),
midnight petrol (#142E34), deep jade (#075E54) and pear (#D6E98B).
Terracotta (#B65341) distinguishes expenses in the chart. It includes a
dark navigation rail, a balance hero panel, a separate monthly cash-flow
chart, compact budget rows, a dedicated activity/planning column and a
split desktop sign-in screen. On narrow screens panels stack; the existing
mobile drawer remains available. All summary values come from the accepted
ledger and its calendar timezone. The cash-flow chart uses elapsed day
ranges and integer cents; no future transactions, opening balances or
mock activity are counted as income. Screen-reader totals are included.

Three additional unit tests validate cash flow, calendar/timezone boundaries,
and empty state. The 77 existing tests remain intact. Server code, database
configuration, dependencies and schema are unchanged. Live browser visual
acceptance on the user's Mac remains necessary; the workspace Chromium
executable is missing. The pre-existing Vite chunk-size warning remains.

## Dashboard polish

- The cash-flow range selector switches between the current Monday-start week
  (daily bars) and the current calendar month (elapsed seven-day buckets).
  Selecting a bar shows both exact amounts; totals exclude future entries.
- Budget cards and Spending Guard show the same current-month expense totals
  against configured spending limits, with 80% and 100% warning thresholds.
  Existing savings goals remain separate. No limit or goal is invented.
  Preferences are still browser-local, account/workspace scoped, and are
  refreshed after changes and across browser tabs.
- Recent Activity displays five compact rows with a link to all transactions.
  Ledger calendar dates are formatted for display without changing stored dates
  or CSV exports. The desktop sidebar can collapse without losing navigation;
  mobile continues to use the drawer.
- Panels use tighter spacing and smaller empty states. Added tests cover week
  boundaries, selected bars, date formatting, immediate spending-limit
  updates, over-limit rendering, and sidebar controls.

No backend/database changes or new dependencies. Visual acceptance on the
user's Mac remains pending.
