# Cash Diet v2 relational design

```mermaid
erDiagram
 USERS ||--o{ LEDGERS : owns
 USERS ||--o{ MEMBERS : joins
 LEDGERS ||--o{ MEMBERS : includes
 LEDGERS ||--o{ BUDGETS : contains
 BUDGETS ||--o{ TRANSACTIONS : funds
 LEDGERS ||--o{ BILLS : schedules
 BUDGETS o|--o{ BILLS : funds
```

Keep existing authentication, sessions, email tokens and membership. Ledger IDs scope all financial records because room creation copies IDs. Use composite keys and foreign keys to prevent cross-workspace references. Keep integer cents, optional budget target, date-only values, timezone and revision. Preserve transaction and bill ordering, import fingerprints, recurrence anchors and optional funding budgets. Derive posting status from workspace-local date. Preserve the existing API snapshot shape and revision conflict semantics.

Migration: take a verified private backup; normalize each SQLite snapshot with the existing ledger logic at a fixed instant; import all records in a PostgreSQL transaction; compare reconstructed snapshots, counts and balances; abort on mismatch. Preserve auth hashes and ownership, and never expose backups. Test room isolation, concurrent revision writes, recurring bill settlement, duplicate CSV imports, undo/redo and migration rollback before switching deployment. Keep SQLite source intact until verification. No frontend colour changes in this phase.
