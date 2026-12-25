import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  MessageCircle,
  ChevronDown,
  ShieldCheck,
  Sparkles,
  Trash2,
} from "lucide-react";
import { request } from "../hooks/useWorkspace";
import {
  assistantStarterGroups,
  ASSISTANT_HISTORY_LIMIT,
} from "../domain/assistant-prompts";
import { formatCurrency, formatLedgerDate } from "../utils";

type Message = {
  role: "user" | "assistant";
  text: string;
  batchAnswers?: { question: string; answer: string }[];
  mode?: "local" | "ai";
  asOf?: string;
  interpretation?: string;
  interpretationUnavailable?: boolean;
  scenarioKind?: "clarification" | "projection";
  choices?: { label: string; question: string }[];
  dateChoice?: { kind: "start" | "end"; min: string; max: string };
  projection?: {
    action?: "save" | "income" | "expense";
    separateSavings?: boolean;
    frequency?: string;
    occurrences?: number;
    firstOccurrence?: string;
    goalCents?: number | null;
    overdueBills?: number;
    unassignedBills?: number;
    scope: string;
    through: string;
    baselineCents: number;
    alternatives: {
      amountCents: number;
      changeCents: number;
      projectedCents: number;
    }[];
  };
  facts?: {
    balanceCents: number;
    incomeCents: number;
    spendingCents: number;
    netCents: number;
  };
};
const frequencyLabels: Record<string, string> = {
  once: "once",
  Daily: "daily",
  Weekly: "each week",
  "Bi-weekly": "every 2 weeks",
  Monthly: "each month",
  Yearly: "each year",
};

export default function AssistantChat({
  enabled,
  shared,
  visible = true,
}: {
  enabled: boolean;
  shared: boolean;
  visible?: boolean;
}) {
  const [history, setHistory] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [selectedDate, setSelectedDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [available, setAvailable] = useState(false);
  const [useModel, setUseModel] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const active = enabled && !shared;
  useEffect(() => {
    if (!active || !visible) return;
    const abort = new AbortController();
    request("/api/assistant/status", { signal: abort.signal })
      .then((x) => setAvailable(x.modelAvailable === true))
      .catch(() => {});
    return () => {
      abort.abort();
    };
  }, [active, visible]);
  useEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
    },
    [active],
  );
  useEffect(() => {
    if (!visible) return;
    if (history.length || busy)
      end.current?.scrollIntoView?.({ block: "nearest", behavior: "instant" });
    else if (log.current) log.current.scrollTop = 0;
  }, [history, busy, visible]);
  async function send(question = draft) {
    const clean = question.trim();
    if (!clean || clean.length > 1200 || pending.current || !active) return;
    const abort = new AbortController();
    pending.current = abort;
    const previousQuestions = history
      .filter((m) => m.role === "user")
      .slice(-ASSISTANT_HISTORY_LIMIT)
      .map((m) => m.text);
    setHistory((old) =>
      [...old, { role: "user" as const, text: clean }].slice(
        -2 * ASSISTANT_HISTORY_LIMIT,
      ),
    );
    setDraft("");
    setSelectedDate("");
    setError("");
    setBusy(true);
    try {
      const reply = await request("/api/assistant/chat", {
        method: "POST",
        signal: abort.signal,
        body: JSON.stringify({
          question: clean,
          useModel: available && useModel,
          previousQuestions,
        }),
      });
      if (!abort.signal.aborted)
        setHistory((old) =>
          [
            ...old,
            {
              role: "assistant" as const,
              text: reply.answer,
              mode: reply.mode,
              asOf: reply.asOf,
              interpretation: reply.interpretation,
              interpretationUnavailable: reply.interpretationUnavailable,
              scenarioKind: reply.scenarioKind,
              projection: reply.projection,
              batchAnswers: reply.batchAnswers,
              choices: reply.choices,
              dateChoice: reply.dateChoice,
              facts: reply.facts,
            },
          ].slice(-2 * ASSISTANT_HISTORY_LIMIT),
        );
    } catch (e) {
      if (!abort.signal.aborted) {
        setError((e as Error).message);
        setHistory((old) => old.slice(0, -1));
        setDraft(clean);
      }
    } finally {
      if (pending.current === abort) {
        pending.current = null;
        setBusy(false);
      }
    }
  }
  if (!active)
    return (
      <section className="assistant-unavailable">
        <ShieldCheck size={25} />
        <h3>
          {shared
            ? "Switch to your personal workspace"
            : "Sign in to use your assistant"}
        </h3>
        <p>
          {shared
            ? "The assistant is restricted to personal ledgers for now. Shared workspace data is never sent."
            : "AI chat needs an authenticated server account. Guest and browser-only profiles do not send financial data."}
        </p>
      </section>
    );
  return (
    <section className="assistant-layout" aria-label="Cash Diet assistant">
      <div className="assistant-panel">
        <header className="assistant-heading">
          <div className="flex items-center gap-3">
            <span className="assistant-mark">
              <Sparkles size={21} />
            </span>
            <div>
              <h3>Cash Diet Assistant</h3>
              <p>Personal workspace · cannot change your money</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setHistory([]);
              setDraft("");
              setSelectedDate("");
              setError("");
            }}
            disabled={busy || !history.length}
            className="assistant-clear"
          >
            <Trash2 size={15} /> Clear chat
          </button>
        </header>
        <div
          ref={log}
          className="assistant-messages"
          role="log"
          aria-live="polite"
          aria-label="Conversation"
        >
          {!history.length && (
            <div className="assistant-welcome">
              <MessageCircle size={27} aria-hidden="true" />
              <h3>What would you like to know about your money?</h3>
              <p>Choose a question or ask about your own situation.</p>
              <div className="assistant-prompts">
                {assistantStarterGroups.map((group) => (
                  <section
                    key={group.title}
                    className="assistant-prompt-group"
                    aria-label={group.title}
                  >
                    <h4>{group.title}</h4>
                    <div className="assistant-prompt-items">
                      {group.questions.map((q) => (
                        <button
                          type="button"
                          key={q}
                          onClick={() => void send(q)}
                          disabled={busy}
                        >
                          {q}
                          <ArrowUp size={16} aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  </section>
                ))}
              </div>
            </div>
          )}
          {history.map((m, i) => {
            // The model leads the conversation, but never replaces the
            // deterministic answer or the structured projection amounts.
            const hasInterpretation = Boolean(m.interpretation);
            const isAI = m.mode === "ai" || hasInterpretation;
            const hasEvidence =
              m.scenarioKind !== "clarification" &&
              (hasInterpretation || m.projection || m.facts);
            return (
              <div
                key={i}
                className={`assistant-message assistant-message--${m.role}`}
              >
                <span className="assistant-message-label">
                  {m.role === "user"
                    ? "You"
                    : isAI
                      ? "AI assistant"
                      : m.scenarioKind === "projection"
                        ? "Budget calculation"
                        : m.scenarioKind === "clarification"
                          ? "One more detail"
                          : "Budget assistant"}
                  {m.asOf ? ` · ${formatLedgerDate(m.asOf)}` : ""}
                </span>
                {m.batchAnswers ? (
                  <section
                    aria-label="Answers to your questions"
                    className="assistant-batch"
                  >
                    {m.batchAnswers.map((item, index) => (
                      <div className="assistant-batch-item" key={index}>
                        <h4>
                          {index + 1}. {item.question}
                        </h4>
                        <p className="assistant-answer">{item.answer}</p>
                      </div>
                    ))}
                    {m.interpretation && (
                      <div className="assistant-batch-item">
                        <h4>AI summary</h4>
                        <p className="assistant-answer">{m.interpretation}</p>
                      </div>
                    )}
                  </section>
                ) : (
                  (m.interpretation || !m.projection) && (
                    <p className="assistant-answer">
                      {m.interpretation ?? m.text}
                    </p>
                  )
                )}
                {m.projection && (
                  <section
                    className="assistant-projection"
                    aria-label="Verified projection"
                  >
                    <div className="assistant-projection-heading">
                      <ShieldCheck size={15} aria-hidden="true" />
                      <span>Estimated balance</span>
                    </div>
                    <p className="assistant-projection-scope">
                      {m.projection.separateSavings
                        ? "Separate savings goal"
                        : m.projection.scope}{" "}
                      · by {formatLedgerDate(m.projection.through)}
                    </p>
                    <dl className="assistant-projection-values">
                      {m.projection.alternatives.map((a, index) => (
                        <div key={index}>
                          <dt>
                            {m.projection?.action === "save"
                              ? "Save "
                              : m.projection?.action === "expense"
                                ? "Spend "
                                : m.projection?.action === "income"
                                  ? "Receive "
                                  : ""}
                            {formatCurrency(a.amountCents / 100)}{" "}
                            {frequencyLabels[m.projection?.frequency ?? ""] ||
                              "each time"}
                          </dt>
                          <dd>{formatCurrency(a.projectedCents / 100)}</dd>
                          {m.projection?.goalCents != null && (
                            <dd className="assistant-projection-note">
                              {a.projectedCents >= m.projection.goalCents
                                ? "Goal reached in this estimate"
                                : `${formatCurrency((m.projection.goalCents - a.projectedCents) / 100)} still needed for your goal`}
                            </dd>
                          )}
                          {a.projectedCents < 0 && (
                            <dd className="assistant-projection-note">
                              Not enough money in this estimate.
                            </dd>
                          )}
                        </div>
                      ))}
                    </dl>
                    <p className="assistant-projection-note">
                      If you make no change:{" "}
                      <strong>
                        {formatCurrency(m.projection.baselineCents / 100)}
                      </strong>
                      .
                      {m.projection.firstOccurrence &&
                        m.projection.occurrences !== undefined &&
                        ` ${m.projection.occurrences} planned change${m.projection.occurrences === 1 ? "" : "s"}, starting ${formatLedgerDate(m.projection.firstOccurrence)}.`}
                    </p>
                    <p className="assistant-projection-note">
                      Estimate only. It assumes your planned amounts and dates
                      stay the same.
                      {m.projection.separateSavings
                        ? " Your existing bills and income are not included."
                        : " Only recorded income, bills and scheduled expenses are included; missing amounts may change the result."}
                      {m.projection.action === "save" &&
                        " You'll still need money available to fund these savings."}
                      {m.projection.action === "expense" &&
                        " Check your upcoming bills and timing before spending."}
                      {!!m.projection.overdueBills &&
                        " Overdue repeating items are excluded."}
                      {!!m.projection.unassignedBills &&
                        " Repeating items without a budget are excluded."}
                    </p>
                  </section>
                )}
                {m.scenarioKind === "clarification" &&
                  i === history.length - 1 &&
                  !busy && (
                    <div className="assistant-choices">
                      {!!m.choices?.length && (
                        <div
                          className="assistant-choice-buttons"
                          role="group"
                          aria-label="Quick answers"
                        >
                          {m.choices.map((choice) => (
                            <button
                              type="button"
                              key={choice.question}
                              onClick={() => void send(choice.question)}
                            >
                              {choice.label}
                            </button>
                          ))}
                        </div>
                      )}
                      {m.dateChoice && (
                        <div className="assistant-date-choice">
                          <label htmlFor="assistant-scenario-date">
                            {m.dateChoice.kind === "start"
                              ? "First date"
                              : "End date"}
                          </label>
                          <input
                            id="assistant-scenario-date"
                            type="date"
                            min={m.dateChoice.min}
                            max={m.dateChoice.max}
                            value={selectedDate}
                            onChange={(e) => setSelectedDate(e.target.value)}
                          />
                          <button
                            type="button"
                            disabled={
                              !selectedDate ||
                              selectedDate < m.dateChoice.min ||
                              selectedDate > m.dateChoice.max
                            }
                            onClick={() =>
                              void send(
                                `${m.dateChoice!.kind === "start" ? "starting" : "by"} ${selectedDate}`,
                              )
                            }
                          >
                            Use this date
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                {m.interpretationUnavailable && (
                  <p className="assistant-fallback" role="status">
                    AI is unavailable right now. Your budget calculation is
                    still available.
                  </p>
                )}
                {hasEvidence && (
                  <details className="assistant-facts assistant-evidence">
                    <summary>
                      <ShieldCheck size={15} aria-hidden="true" />
                      <span>
                        {m.projection
                          ? "How we calculated this"
                          : hasInterpretation
                            ? "See the budget analysis and numbers"
                            : "See your budget numbers"}
                      </span>
                      <ChevronDown
                        size={15}
                        className="assistant-evidence-chevron"
                        aria-hidden="true"
                      />
                    </summary>
                    <div className="assistant-evidence-content">
                      {!m.batchAnswers &&
                        (hasInterpretation || m.projection) && (
                          <>
                            {m.projection && <h4>Calculation details</h4>}
                            <p>{m.text}</p>
                          </>
                        )}
                      {m.facts && (
                        <>
                          <h4>Your current budget numbers</h4>
                          <dl>
                            <div>
                              <dt>Current balance</dt>
                              <dd>
                                {formatCurrency(m.facts.balanceCents / 100)}
                              </dd>
                            </div>
                            <div>
                              <dt>Income this month</dt>
                              <dd>
                                {formatCurrency(m.facts.incomeCents / 100)}
                              </dd>
                            </div>
                            <div>
                              <dt>Spending this month</dt>
                              <dd>
                                {formatCurrency(m.facts.spendingCents / 100)}
                              </dd>
                            </div>
                            <div>
                              <dt>Income minus spending</dt>
                              <dd>{formatCurrency(m.facts.netCents / 100)}</dd>
                            </div>
                          </dl>
                        </>
                      )}
                    </div>
                  </details>
                )}
              </div>
            );
          })}
          {busy && (
            <p className="assistant-loading" role="status">
              {available && useModel
                ? "Thinking about your question…"
                : "Checking your budget…"}
            </p>
          )}
          <div ref={end} />
        </div>
        {error && (
          <p role="alert" className="assistant-error">
            {error}
          </p>
        )}
        <form
          className="assistant-compose"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label className="sr-only" htmlFor="assistant-question">
            Ask about your finances
          </label>
          <textarea
            id="assistant-question"
            rows={2}
            maxLength={1200}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            readOnly={busy}
            aria-describedby="assistant-compose-hint"
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder="Ask about your finances…"
          />
          <button
            type="submit"
            disabled={busy || !draft.trim()}
            aria-label="Send question"
          >
            <ArrowUp size={21} />
          </button>
        </form>
        <p id="assistant-compose-hint" className="assistant-disclaimer">
          Enter to send · Shift+Enter for a new line.
        </p>
        <p className="assistant-disclaimer">
          Chat remembers your last 24 questions until you clear chat, refresh,
          sign out or switch workspaces. Estimates are not guarantees.
        </p>
      </div>
      <aside className="assistant-settings" aria-label="Assistant settings">
        <h3>
          <ShieldCheck size={19} /> Privacy & model
        </h3>
        <p>
          Your budget calculations work without sending data to an AI service.
        </p>
        <label className="assistant-opt-in">
          <input
            type="checkbox"
            checked={useModel}
            disabled={!available || busy}
            onChange={(e) => setUseModel(e.target.checked)}
          />{" "}
          Use external AI model
        </label>
        {!available ? (
          <p>
            AI is not set up yet. You can still calculate and review your
            budget.
          </p>
        ) : (
          <p>
            When enabled, your question, up to four recent questions, budget
            names, summary amounts and any verified calculation may be sent to
            OpenAI. API usage may incur charges. Do not enter sensitive
            identifiers.
          </p>
        )}
        <div className="assistant-readonly">
          <ShieldCheck size={16} /> Chat cannot change your budgets or
          transactions.
        </div>
      </aside>
    </section>
  );
}
