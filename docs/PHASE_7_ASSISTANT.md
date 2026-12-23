# Phase 7A — Cash Diet assistant

The first assistant increment adds a dedicated desktop/mobile chat view and
an authenticated, read-only server API. The server looks up the personal
workspace exclusively from the current session, using the existing SQLite or
PostgreSQL adapter; no client-supplied user ID, workspace ID or SQL is accepted.
The current implementation aggregates the server-read ledger in TypeScript
using integer cents. Dedicated SQL aggregation and historical analytical
queries are a subsequent increment, not claimed as implemented here.

## Run without any API key

Start the development server as usual. Sign into your personal server
account and open AI Assistant. The default is deterministic local analytics
(not an LLM) for balances, monthly/weekly cash flow, spending by budget,
previous-month comparison, savings goals and the next 30 days of explicitly
scheduled transactions. The last item is a scheduled-only scenario, not a
statistical forecast, and excludes unscheduled recurring bills.

## Optional OpenAI model

To enable conversational AI, configure both server-only variables in your
local ignored .env: OPENAI_API_KEY and OPENAI_MODEL. Choose an available
Responses API text model, for example gpt-6-luna if available to your API
project. API billing is separate from ChatGPT subscriptions. No key is
required for the local mode. Do not put an API key in VITE_ variables, a
frontend bundle, GitHub, or chat.

Restart the server. When enabled, users must opt in to external AI in the
assistant panel before any model call. The request includes the question,
up to four recent user questions, and server-calculated summary figures
including up to 30 budget names and their aggregate amounts. No raw transaction
descriptions, account credentials, session token, user ID or connection
string is sent by the app. The model has no tools or write access; it can
still make mistakes. The UI displays exact verified ledger figures separately.
Responses requests use store:false; this does not promise zero provider
retention. Consult the provider's data controls before using real financial data.

The endpoint enforces existing session authentication and trusted request
origins. Input size and model output tokens are capped. Local requests are
rate-limited per account; model requests have per-account and global limits.
Provider failures return a generic error without exposing provider details.
The chat transcript is view-local and disappears on leaving the assistant,
clearing chat or switching accounts. Shared workspaces and guest sessions
are not supported. No new database tables, dependencies or production rollout.

## Verification

Unit tests use fictional fixtures and an injected fake provider, never a
live API key. API tests verify isolation, consent, malformed input and no
ledger mutation. The isolated PostgreSQL integration suite also validates
the endpoint against the real relational storage adapter. Browser UI tests
cover prompt submission, model opt-in and chat clearing.

Remaining work: connect a real model only when the user enables billing and
consents to data sharing; visual/macOS acceptance; advanced SQL analytical
views and queries, forecast evaluation, Plaid sandbox pipeline, and
text-to-speech. Never use live customer records for initial tests.

See [Phase 7B](PHASE_7B_INTELLIGENCE.md) for the subsequent scenario engine,
local recommendation rules, view-scoped follow-up memory, and separate optional AI interpretation.
