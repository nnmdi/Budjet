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

COMMIT;
