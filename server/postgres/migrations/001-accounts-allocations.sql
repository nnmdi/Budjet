-- Additive migration: no existing amounts, dates, or user records are changed.
BEGIN;
SET LOCAL search_path = public, pg_catalog;
CREATE TABLE IF NOT EXISTS financial_accounts (
  ledger_id text REFERENCES ledgers ON DELETE CASCADE,
  id text,
  nickname text NOT NULL CHECK(length(nickname) BETWEEN 1 AND 80),
  opening_balance_cents bigint CHECK(opening_balance_cents BETWEEN -1000000000000 AND 1000000000000),
  position integer NOT NULL CHECK(position >= 0),
  PRIMARY KEY(ledger_id,id), UNIQUE(ledger_id,nickname)
);
ALTER TABLE budgets ADD COLUMN IF NOT EXISTS mode text CHECK(mode IN ('tracking','funded'));
ALTER TABLE transactions ADD COLUMN IF NOT EXISTS account_id text;
DO $migration$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.transactions'::regclass AND conname='transactions_account_fk') THEN
    ALTER TABLE transactions ADD CONSTRAINT transactions_account_fk FOREIGN KEY(ledger_id,account_id) REFERENCES financial_accounts;
  END IF;
END $migration$;
CREATE TABLE IF NOT EXISTS budget_transfers (
  ledger_id text REFERENCES ledgers ON DELETE CASCADE,
  id text,
  from_budget_id text NOT NULL,
  to_budget_id text NOT NULL,
  amount_cents bigint NOT NULL CHECK(amount_cents BETWEEN 1 AND 1000000000000),
  date date NOT NULL,
  position integer NOT NULL CHECK(position >= 0),
  PRIMARY KEY(ledger_id,id),
  CHECK(from_budget_id<>to_budget_id),
  FOREIGN KEY(ledger_id,from_budget_id) REFERENCES budgets ON DELETE CASCADE,
  FOREIGN KEY(ledger_id,to_budget_id) REFERENCES budgets ON DELETE CASCADE
);
-- Existing tagged statements already contain a normalized account nickname.
-- Backfill only those links, never infer a starting balance or change a financial entry.
WITH tagged AS MATERIALIZED (
  SELECT ledger_id, (substr(import_key,length('cashdiet.statement.v2:')+1)::jsonb->>0) AS nickname
  FROM transactions WHERE left(import_key,length('cashdiet.statement.v2:'))='cashdiet.statement.v2:'
), distinct_sources AS (
  SELECT DISTINCT ledger_id,nickname FROM tagged
), missing AS (
  SELECT s.* FROM distinct_sources s
  WHERE NOT EXISTS (SELECT 1 FROM financial_accounts a WHERE a.ledger_id=s.ledger_id AND a.id='statement:'||s.nickname)
)
INSERT INTO financial_accounts(ledger_id,id,nickname,position)
SELECT m.ledger_id,'statement:'||m.nickname,m.nickname,
  (COALESCE((SELECT max(a.position)+1 FROM financial_accounts a WHERE a.ledger_id=m.ledger_id),0)
  + row_number() OVER(PARTITION BY m.ledger_id ORDER BY m.nickname)-1)::integer
FROM missing m ON CONFLICT(ledger_id,id) DO NOTHING;

WITH tagged AS MATERIALIZED (
  SELECT ledger_id,id,'statement:'||(substr(import_key,length('cashdiet.statement.v2:')+1)::jsonb->>0) AS account_id
  FROM transactions WHERE left(import_key,length('cashdiet.statement.v2:'))='cashdiet.statement.v2:'
)
UPDATE transactions t SET account_id=s.account_id
FROM tagged s WHERE t.ledger_id=s.ledger_id AND t.id=s.id AND t.account_id IS NULL;

UPDATE budgets b SET mode='tracking'
WHERE b.mode IS NULL AND b.opening_balance_cents=0 AND b.target_balance_cents IS NULL
  AND EXISTS(SELECT 1 FROM transactions t WHERE t.ledger_id=b.ledger_id AND t.budget_id=b.id
    AND left(t.import_key,length('cashdiet.statement.v2:'))='cashdiet.statement.v2:')
  AND NOT EXISTS(SELECT 1 FROM transactions t WHERE t.ledger_id=b.ledger_id AND t.budget_id=b.id
    AND left(t.import_key,length('cashdiet.statement.v2:')) IS DISTINCT FROM 'cashdiet.statement.v2:')
  AND NOT EXISTS(SELECT 1 FROM budget_transfers x WHERE x.ledger_id=b.ledger_id AND (x.from_budget_id=b.id OR x.to_budget_id=b.id));

CREATE INDEX IF NOT EXISTS transactions_account_date ON transactions(ledger_id,account_id,date);
CREATE INDEX IF NOT EXISTS budget_transfers_from ON budget_transfers(ledger_id,from_budget_id);
CREATE INDEX IF NOT EXISTS budget_transfers_to ON budget_transfers(ledger_id,to_budget_id);
ALTER TABLE financial_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE budget_transfers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON financial_accounts, budget_transfers FROM PUBLIC;
DO $security$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('REVOKE ALL ON public.financial_accounts, public.budget_transfers FROM %I', role_name);
    END IF;
  END LOOP;
END $security$;
COMMIT;
