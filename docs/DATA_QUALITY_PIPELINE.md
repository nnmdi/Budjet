# Cash Diet — Statement ingestion and data quality

## Scope

Desktop CSV import, not direct bank connectivity. The importer operates in the
active workspace. The file itself, its name, and raw rows are kept in the browser;
only the confirmed normalized ledger snapshot is sent to the existing API. No
demo statement is bundled, and tests use temporary fictional records only.

## Pipeline

1. **Extract** a comma-separated file with quoted fields, a header and at least one
   data record. Limit UTF-8 bytes to 10 MB and data records to 50,000 before
   processing. Blank records are ignored; record numbers refer to nonblank CSV
   records (quoted multiline fields remain one record).
2. **Map** recognized, unambiguous headers; require distinct date, description and
   amount columns. Optional direction and budget columns must also be distinct.
   There is no positional guessing. Explicit debit/credit values override the
   selected sign convention.
3. **Validate and transform** real calendar dates, strict USD amounts to two
   decimals, nonzero amounts, field counts, known directions, descriptions and
   budget names. Block imports when any source record is rejected. Correct the
   mapping or source file; no automatic partial load. Without a budget column,
   default to General instead of automatically assigning unvalidated merchant
   classifications. Review and edit the budget, direction, description and amount
   or explicitly exclude valid records. Changing the mapping resets edits.
4. **Reconcile** selected rows into matching and new records by a multiset
   fingerprint (workspace budget, date, direction, integer cents, normalized
   description). Repeated identical purchases in one file retain multiplicity;
   repeated uploads with unchanged mapping do not create more rows. Show
   record-level match status and selected/skipped/new totals in cents.
5. **Load atomically**: recompute the plan from the latest serialized workspace,
   compare its report (including skipped positions) to the confirmed preview,
   create any required budgets with zero opening balances, then apply all
   transactions in one snapshot. Check actual inserted IDs, counts and totals
   against the plan. The regular API uses revision checks and atomic database
   writes; rejected or unconfirmed saves retain the preview. A no-op repeat
   creates no new revision through the workspace hook. Future entries are
   scheduled, not included in current posted balances.
6. **Confirm** only after the workspace accepts the change. A repeat containing no
   new transactions is reported without sending a write. Import receipts are
   session-view summaries, not a persistent audit log.

## Invariants and evidence

- Source records = valid + rejected; import blocked unless rejected = 0.
- Valid records = selected + explicitly excluded.
- Selected count, income cents and expense cents = skipped + inserted.
- Inserted IDs and totals match the accepted normalized ledger.
- Test fixture: 50,000 valid rows of one cent each, 50,000 cents expected
  expense; no rows rejected or matched, no actual database write.
- A four-record fixture with one existing identical purchase reconciles
  10001 income cents, 2050 expense cents and 7951 net cents selected;
  1 existing match, 3 additions, with 8476 net cents newly imported. Posted
  balance is 8951 cents; the future-dated expense is scheduled.
- Tests cover malformed monetary formatting, invalid dates, missing/ambiguous
  columns, row widths, direction, invalid budget names, repeated imports,
  stale previews, explicit exclusions, large input, failed saves, double
  submission, and receipt presentation. A separate PostgreSQL CI case checks
  the stored rows and independently aggregates the cents using SQL.

## Limitations and production gates

New statement imports require an account nickname. Their normalized source
fingerprint and account nickname form the matching key, independent of budget
assignment. A versioned import_key records source nickname, import batch ID,
nonblank CSV record number, and original normalized fingerprint. Settings shows
surviving rows and batches per nickname. Legacy records without source metadata
are flagged for review rather than assumed to belong to that account.
Nicknames are user-supplied, not bank-verified identifiers; reused/mistyped
nicknames and legitimately identical transactions in different overlapping
files remain ambiguous. Data corrections to source values can change matching.
The metadata is mutable with its transaction and not an immutable audit log.
CSVs with separate debit and
credit amount columns require conversion to one signed amount column; only USD
amounts are supported, not currency conversion. The 50,000-row check measures
parsing and reconciliation, not browser throughput, HTTP payload feasibility,
or a full production database load. The existing ledger/body limits still
apply.

Phase 9 adds an additive schema migration and manual source accounts (see [accounts and allocations](PHASE_9_ACCOUNTS_AND_ALLOCATIONS.md)). Next: verified source-account identity
and a separate immutable batch/row audit log with durable receipts; then
implement authorized SQL rollups and running balances with independent reference
calculations. The v2 metadata uses the existing import_key column, requiring no
schema change or data rewrite.
Evaluate forecasting with chronological holdouts versus a simple baseline
before treating any estimate as an accurate predictive model. Keep actual
provider behavior, security reviews and production acceptance as separate
gates. No real financial records, Supabase credentials, or API charges are
needed for these tests.
