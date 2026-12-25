# Phase 9 — Account identity and budget allocations

## Data model

- A financial account is a user-defined statement-source nickname, scoped to a workspace. It is not a verified bank or Plaid account. An account may have a manually supplied starting balance. A missing balance means unknown, not zero.
- Financial transactions remain the only inputs to posted income and spending. They may reference an account, but existing unassigned entries are preserved. Accounts are a separate view of the same activity, not extra funds added to the dashboard.
- A budget is either funded or a tracking category. Legacy zero-opening, no-goal categories containing only source-tagged statement entries are classified as tracking. Users can explicitly choose funded/tracking when eligible. Tracking categories retain their exact net amount and monthly spending-limit alerts but do not generate overdraft or reserve alerts.
- A budget transfer allocates funds between two budget IDs. Its cents are subtracted from one and added to the other, with no new income/expense or change in account activity. It does not move real money. Transfers are saved atomically, reject insufficient source funds, and participate in normal workspace undo/redo. Linked budgets cannot be deleted until their transfer records are removed.
- The ledger's normalized JSON backup includes accounts, account links, mode and allocation records. Ordinary transaction CSV exports do not include the entire account/transfer state; use the JSON backup for restoration.

## Relational model

```mermaid
erDiagram
  LEDGERS ||--o{ FINANCIAL_ACCOUNTS : contains
  LEDGERS ||--o{ BUDGETS : contains
  FINANCIAL_ACCOUNTS o|--o{ TRANSACTIONS : source
  BUDGETS ||--o{ TRANSACTIONS : categorizes
  BUDGETS ||--o{ BUDGET_TRANSFERS : source
  BUDGETS ||--o{ BUDGET_TRANSFERS : destination
```

Composite foreign keys enforce workspace scope. Money uses integer cents. The PostgreSQL adapter writes the new rows with the existing transaction and version checks; the SQLite-to-PostgreSQL migration reconciles transfer-aware budget balances. The new SQL tables are server-only with RLS enabled and no browser grants.

## Development update

1. Stop the local development server and export the workspace JSON backup. Make a database backup before any schema migration. Confirm the configured connection is your existing development Supabase, not production. Never share the credentials.
2. Pull the development branch and run `npm ci`.
3. Review `server/postgres/migrations/001-accounts-allocations.sql`. Run:

   ```bash
   NODE_ENV=development DB_DRIVER=postgres npm run migrate:accounts -- --apply
   ```

   This additive migration is idempotent; it creates tables/columns, links existing valid source-tagged imports, and classifies eligible legacy categories. It does not change transaction amounts, opening balances or dates, and does not seed any fixtures. A missing/invalid schema or malformed lineage fails rather than guessing. Use the full schema only on an empty database.
4. Start the development server as usual. PostgreSQL readiness now expects all eleven private tables.
5. Open **Accounts**. Verify the existing statement account's recorded income and spending. If there is no known opening balance, the estimated bank balance must remain unknown. Allocate a small amount from a positive budget to another budget, check exact resulting balances and unchanged cash flow, then reload to verify persistence. Undo/remove the test transfer before using real data.
6. Import the identical CSV with the same account nickname: the preview must reject already imported records. Remove any fictional test records from the development workspace after testing.

## Limitations and next gates

This is manual account tracking and budget allocation, not bank-account synchronization, verified reconciliation, or bank-to-bank transfer matching. Opening balances are manually supplied before the earliest included entry, and must be reconsidered if earlier history is imported. Account estimates may be incomplete and are not included in predictive cash flow or the ledger total. Real transfers between financial accounts need a separate matched-pair ingestion design so transfers in downloaded bank statements are not treated as income or spending. No production release or Plaid/voice integration is enabled by this change.
