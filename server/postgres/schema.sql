BEGIN;
SET LOCAL search_path = public, pg_catalog;
CREATE TABLE users(id text PRIMARY KEY,email text NOT NULL UNIQUE,name text NOT NULL,password text NOT NULL,verified_at bigint,auth_version integer NOT NULL DEFAULT 0);
CREATE TABLE sessions(hash text PRIMARY KEY,user_id text NOT NULL REFERENCES users ON DELETE CASCADE,expires bigint NOT NULL);
CREATE TABLE email_tokens(hash text PRIMARY KEY,user_id text NOT NULL REFERENCES users ON DELETE CASCADE,purpose text NOT NULL CHECK(purpose IN ('verify','reset')),expires bigint NOT NULL);
CREATE INDEX email_token_user ON email_tokens(user_id,purpose);
CREATE TABLE auth_limits(key text PRIMARY KEY,count integer NOT NULL,expires bigint NOT NULL);
CREATE INDEX auth_limit_expiry ON auth_limits(expires);
CREATE TABLE ledgers(id text PRIMARY KEY,owner text NOT NULL REFERENCES users,kind text NOT NULL CHECK(kind IN ('personal','room')),version bigint NOT NULL CHECK(version>0),invite text,time_zone text NOT NULL);
CREATE TABLE members(ledger_id text REFERENCES ledgers ON DELETE CASCADE,user_id text REFERENCES users ON DELETE CASCADE,PRIMARY KEY(ledger_id,user_id));
CREATE TABLE budgets(ledger_id text REFERENCES ledgers ON DELETE CASCADE,id text,name text NOT NULL,created date NOT NULL,opening_balance_cents bigint NOT NULL CHECK(abs(opening_balance_cents)<=1000000000000),target_balance_cents bigint,position integer NOT NULL,PRIMARY KEY(ledger_id,id),UNIQUE(ledger_id,name),UNIQUE(ledger_id,position));
CREATE TABLE transactions(ledger_id text NOT NULL,id text NOT NULL,budget_id text NOT NULL,date date NOT NULL,type text NOT NULL CHECK(type IN ('profit','expense')),amount_cents bigint NOT NULL CHECK(amount_cents BETWEEN 1 AND 1000000000000),description text NOT NULL,recurrence text NOT NULL,import_key text,position integer NOT NULL,PRIMARY KEY(ledger_id,id),UNIQUE(ledger_id,position),FOREIGN KEY(ledger_id,budget_id) REFERENCES budgets ON DELETE CASCADE);
CREATE INDEX transactions_budget_date ON transactions(ledger_id,budget_id,date);
CREATE TABLE bills(ledger_id text REFERENCES ledgers ON DELETE CASCADE,id text,budget_id text,name text NOT NULL,amount_cents bigint NOT NULL CHECK(amount_cents BETWEEN 1 AND 1000000000000),frequency text NOT NULL CHECK(frequency IN ('Daily','Weekly','Bi-weekly','Monthly','Yearly')),type text NOT NULL CHECK(type IN ('profit','expense')),icon text NOT NULL CHECK(icon IN ('subscription','rent','salary')),due_date date NOT NULL,anchor_date date NOT NULL,position integer NOT NULL,PRIMARY KEY(ledger_id,id),UNIQUE(ledger_id,position),FOREIGN KEY(ledger_id,budget_id) REFERENCES budgets ON DELETE CASCADE);
CREATE INDEX bills_due ON bills(ledger_id,due_date);

-- Server-only tables: no browser Data API grants or policies.
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.users FROM PUBLIC;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sessions FROM PUBLIC;
ALTER TABLE public.email_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_tokens FROM PUBLIC;
ALTER TABLE public.auth_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auth_limits FROM PUBLIC;
ALTER TABLE public.ledgers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ledgers FROM PUBLIC;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.members FROM PUBLIC;
ALTER TABLE public.budgets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.budgets FROM PUBLIC;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.transactions FROM PUBLIC;
ALTER TABLE public.bills ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bills FROM PUBLIC;
DO $security$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('REVOKE ALL ON public.users, public.sessions, public.email_tokens, public.auth_limits, public.ledgers, public.members, public.budgets, public.transactions, public.bills FROM %I', role_name);
    END IF;
  END LOOP;
END $security$;

-- Index common expiry, user membership, ownership and foreign-key lookups.
CREATE INDEX IF NOT EXISTS sessions_user ON public.sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_expiry ON public.sessions(expires);
CREATE INDEX IF NOT EXISTS email_tokens_expiry ON public.email_tokens(expires);
CREATE INDEX IF NOT EXISTS ledgers_owner_kind ON public.ledgers(owner,kind);
CREATE INDEX IF NOT EXISTS members_user_ledger ON public.members(user_id,ledger_id);
CREATE INDEX IF NOT EXISTS bills_budget ON public.bills(ledger_id,budget_id);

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
