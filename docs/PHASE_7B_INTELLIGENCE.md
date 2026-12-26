# Phase 7B — Financial scenario engine and conversational context

## Architecture

The authenticated assistant endpoint reads a current personal ledger snapshot
from the configured SQLite or PostgreSQL store. TypeScript aggregates and
normalizes its financial data. A bounded, deterministic natural-language parser
extracts a supported scenario and the calculation engine works in integer
cents with the workspace's calendar timezone. No model is needed for supported
projections, clarify-first responses, or the local recommendation rules.

The optional external model can interpret completed results (and provide broader
conversation), but the verified answer and projected amounts stay separate
from its plain-text interpretation. A failed interpretation does not erase a
completed verified result. Clarification requests stay local. The model is
not a financial calculator or a source of new ledger facts. It has no write
access or bank access.

### Conversational presentation

When an opted-in model returns an interpretation, it is the primary chat
message. The full verified analysis, ledger snapshot and calculation assumptions
remain available in a collapsed evidence section. For projections, the exact
computed outcomes, scope and horizon also appear in a compact visible summary.
The AI is prompted to interpret rather than repeat those figures. If no
interpretation is available, the local answer remains the primary message.
Consent and the read-only data flow are unchanged.

## Examples (use your own budget names and future dates)

- If I save $150 every paycheck, how much will I have by August?
  - Reply with the frequency and next payday: e.g. "biweekly starting YYYY-MM-DD".
  - Choose "new savings" (zero opening balance), "starting with $500",
    or "use" followed by the exact existing budget name in quotes.
  - Revise the amount with "$200 instead", or the end date with "by YYYY-MM-DD".
- Compare saving $150 vs $200 weekly starting today by YYYY-MM-DD, new savings.
- Compare saving $100 versus $200 every two weeks for three months, starting from $0.
  - Confirm the first contribution date when asked ("starting today" or a date).
  - Follow up with "What if I increase the $200 to $250?" or
    "What if I extend that to six months?" without repeating the scenario.
- What if I spend $100 from "Food" by YYYY-MM-DD?
- If I receive $200 monthly starting YYYY-MM-DD by YYYY-MM-DD?
- What spending habits should I improve?

Supported actions: save/contribute, receive/earn/deposit, spend/pay/buy/afford.
A single action and one amount or two alternatives using "vs" are supported.
Dollar amounts can have up to two decimal places. Frequencies: once, daily,
weekly, biweekly (every 14 days), monthly, yearly. An unspecified payday
frequency and first occurrence require clarification. Twice-monthly dates,
percentage scenarios, mixed actions, interest, tax, lending and investment
returns are not modeled. The horizon is at most 730 days. An opening balance
introduced by "starting from", "starting with", or "starting at" is not
counted as another contribution option. Positive whole-number durations such
as "for three months" or "over 12 weeks" begin at the first contribution;
"in three months" instead counts from the current workspace day. A duration
revision replaces the previous horizon, while retaining the other assumptions.
A month without a
day means its first day (next occurrence if year omitted); "end of August"
means its last day. Dates are inclusive. Recurring month-end dates clamp to
the calendar without drifting. The engine asks for explicit dates when it
cannot parse the timing; it is not a general-purpose natural-language model.

## Data and uncertainty

A whole-ledger or named-budget projection starts from recorded current balance,
adds known future-dated income, subtracts known future-dated expenses and
models recorded recurring bills/income through the end date. Exact scheduled
matches by date, budget, amount and direction count once, as a heuristic;
differently dated, differently priced or unassigned matches can still overlap.
Overdue unresolved recurring items and their future repeats are excluded with
a warning. Unassigned bills are excluded from a single-budget projection with
a warning. No transactions are automatically generated or posted.

A new/custom savings scenario is separate and includes only its opening amount
and proposed savings contributions. Savings allocated inside a named budget
are not treated as new whole-ledger wealth: availability of the funds to
transfer is not assumed. A savings goal gap is based on the existing budget
target where one exists. Expense results show potential shortfalls but do not
establish affordability or guarantee future balances.

Recommendations identify the largest recorded spending budget, cash flow and
an outstanding savings target, explain why they matter and invite follow-up.
They do not claim that the largest spending category is discretionary, or
that recorded cash flow captures all obligations. No statistical uncertainty
interval, interest or unrecorded spending trend is estimated.

## Memory and privacy

The assistant replays up to 24 recent user questions in the current
conversation to resolve supported scenario fragments. A new scenario replaces
the previous one; an unrelated question resets scenario context. The view
retains a bounded transcript, not persistent memory across sessions. Clearing
chat, refreshing, signing out, changing accounts or changing workspaces resets it. Navigating between tabs within the same session retains it. A relative date is evaluated using the
current workspace day at each request. The model, when explicitly enabled,
receives up to four prior user questions, summarized ledger facts and any
verified calculation. It may make mistakes; its interpretation is labeled
separately. See Phase 7A documentation for API key setup and consent.

## Validation and rollout

Run npm run lint, npm test, npm run build, and npm run build:pages. The
PostgreSQL integration suite uses a disposable test database, never the
personal Supabase project. Fixtures are confined to tests. No schema changes,
live bank connection, new dependency or production deployment is necessary.
Use a development server and a test account for the initial acceptance test.

Remaining: real provider acceptance and billing/consent if enabled, persistent
conversation memory if desired, broader scenario parsing, time-series forecasts
with evaluation/backtesting and empirically supported uncertainty, Plaid sandbox
and text-to-speech. Deploy to production only after acceptance.

### Assistant usability refinements

- Local answers and optional AI interpretations use everyday language and lead with the practical takeaway. The model is asked to explain unfamiliar financial terms, keep paragraphs short, and ask one follow-up at a time.
- Both local and AI-backed projections prominently show the calculated balance, selected scope and readable end date, comparison amounts, balance without the change, and any savings goal gap. The original deterministic calculation and assumptions stay in an expandable section. Negative balances, excluded overdue items, and funding/timing caveats remain visible.
- Deterministic clarification responses may contain quick replies (frequency, starting at zero, common horizons) and a bounded native date selection. These controls submit ordinary supported follow-up questions, reuse conversation history, and never write to a budget. The server independently validates the scenario and does not call the model for clarification.
- Desktop keyboard shortcuts: Enter sends; Shift+Enter adds a line. Clear labels, visible keyboard focus, larger controls and wrapping date/frequency choices support narrow displays.
- The existing opt-in for the external AI model remains off by default; the financial engine still works without a model, and API limits and personal-workspace restrictions are unchanged. The interface does not guarantee affordability or future outcomes.

### Manual test follow-up

- Accept the natural-language cadence "every two weeks" as every 14 days. Compare two saving amounts using the existing exact-cent engine.
- Independent questions on separate lines (up to eight, each ending in a question mark, optional list markers) are answered individually from one ledger snapshot. A mixed list asks users to submit what-if scenarios separately, avoiding ambiguous scenario memory. The model is called at most once for an opted-in list and cannot replace the individual calculated answers.

### Conversational regression and quality gates

- A comparison can be edited by naming the old and new amounts (for example,
  "increase the $200 to $250"). Only the selected amount changes; scope,
  dates, cadence and opening balance are kept. A bare replacement with two
  existing choices requests clarification rather than discarding an option.
- A reply such as "200 vs 250" replaces the pair; "recurring" retains an
  already established recurring cadence. An explicit new deadline or first
  contribution date retains the other assumptions. Unknown changes are not
  presented as fresh calculations.
- The regression suite covers exact cents across calendar horizons, ambiguous
  revisions and recovery, independent questions, authenticated loopback HTTP
  conversations and read-only ledger behavior. Model calls are simulated in
  automated tests, never billed to a real account. An exhausted model quota
  does not prevent access to completed deterministic calculations.
- Quality gates are TypeScript checking, the complete test suite, both builds,
  and disposable PostgreSQL integration in CI. Live Luna behavior and browser
  presentation still need acceptance on a configured development environment.
  The last-24-question context window is bounded and not persistent memory.
