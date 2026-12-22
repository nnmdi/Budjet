-- Optional patch for an existing Cash Diet development database. Review and back up before applying.
BEGIN;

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
