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
import { assistantStarterGroups } from "../domain/assistant-prompts";
import { formatCurrency, formatLedgerDate } from "../utils";

type Message = {
  role: "user" | "assistant";
  text: string;
  mode?: "local" | "ai";
  asOf?: string;
  interpretation?: string;
  interpretationUnavailable?: boolean;
  scenarioKind?: "clarification" | "projection";
  projection?: {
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
export default function AssistantChat({
  enabled,
  shared,
}: {
  enabled: boolean;
  shared: boolean;
}) {
  const [history, setHistory] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [available, setAvailable] = useState(false);
  const [useModel, setUseModel] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const active = enabled && !shared;
  useEffect(() => {
    if (!active) return;
    const abort = new AbortController();
    request("/api/assistant/status", { signal: abort.signal })
      .then((x) => setAvailable(x.modelAvailable === true))
      .catch(() => {});
    return () => {
      abort.abort();
      pending.current?.abort();
      pending.current = null;
    };
  }, [active]);
  useEffect(() => {
    if (history.length || busy)
      end.current?.scrollIntoView?.({ block: "nearest", behavior: "instant" });
    else if (log.current) log.current.scrollTop = 0;
  }, [history, busy]);
  async function send(question = draft) {
    const clean = question.trim();
    if (!clean || clean.length > 1200 || pending.current || !active) return;
    const abort = new AbortController();
    pending.current = abort;
    const previousQuestions = history
      .filter((m) => m.role === "user")
      .slice(-8)
      .map((m) => m.text);
    setHistory((old) =>
      [...old, { role: "user" as const, text: clean }].slice(-24),
    );
    setDraft("");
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
              facts: reply.facts,
            },
          ].slice(-24),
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
              <p>Personal workspace · read-only</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setHistory([]);
              setDraft("");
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
            const hasEvidence = hasInterpretation || m.projection || m.facts;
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
                        ? "Verified calculation"
                        : m.scenarioKind === "clarification"
                          ? "Scenario follow-up"
                          : "Local analytics"}
                  {m.asOf ? ` · ${formatLedgerDate(m.asOf)}` : ""}
                </span>
                <p className="assistant-answer">{m.interpretation ?? m.text}</p>
                {m.projection && hasInterpretation && (
                  <section
                    className="assistant-projection"
                    aria-label="Verified projection"
                  >
                    <div className="assistant-projection-heading">
                      <ShieldCheck size={15} aria-hidden="true" />
                      <span>Conditional projection</span>
                    </div>
                    <p className="assistant-projection-scope">
                      {m.projection.scope} · through{" "}
                      {formatLedgerDate(m.projection.through)}
                    </p>
                    <dl className="assistant-projection-values">
                      {m.projection.alternatives.map((a, index) => (
                        <div key={index}>
                          <dt>
                            {formatCurrency(a.amountCents / 100)} per occurrence
                          </dt>
                          <dd>{formatCurrency(a.projectedCents / 100)}</dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                )}
                {m.interpretationUnavailable && (
                  <p className="assistant-fallback" role="status">
                    AI interpretation unavailable. Showing verified local
                    analysis.
                  </p>
                )}
                {hasEvidence && (
                  <details className="assistant-facts assistant-evidence">
                    <summary>
                      <ShieldCheck size={15} aria-hidden="true" />
                      <span>
                        {m.projection
                          ? "Verified calculation & assumptions"
                          : hasInterpretation
                            ? "Verified analysis & ledger figures"
                            : "Verified ledger figures"}
                      </span>
                      <ChevronDown
                        size={15}
                        className="assistant-evidence-chevron"
                        aria-hidden="true"
                      />
                    </summary>
                    <div className="assistant-evidence-content">
                      {hasInterpretation && <p>{m.text}</p>}
                      {m.projection && (
                        <>
                          <h4>Projection breakdown</h4>
                          <dl>
                            <div>
                              <dt>Without proposed change</dt>
                              <dd>
                                {formatCurrency(
                                  m.projection.baselineCents / 100,
                                )}
                              </dd>
                            </div>
                            {m.projection.alternatives.map((a, index) => (
                              <div key={index}>
                                <dt>
                                  {formatCurrency(a.amountCents / 100)} per
                                  occurrence
                                </dt>
                                <dd>
                                  {formatCurrency(a.projectedCents / 100)}
                                </dd>
                              </div>
                            ))}
                          </dl>
                        </>
                      )}
                      {m.facts && (
                        <>
                          <h4>Ledger snapshot</h4>
                          <dl>
                            <div>
                              <dt>Current balance</dt>
                              <dd>
                                {formatCurrency(m.facts.balanceCents / 100)}
                              </dd>
                            </div>
                            <div>
                              <dt>Monthly income</dt>
                              <dd>
                                {formatCurrency(m.facts.incomeCents / 100)}
                              </dd>
                            </div>
                            <div>
                              <dt>Monthly spending</dt>
                              <dd>
                                {formatCurrency(m.facts.spendingCents / 100)}
                              </dd>
                            </div>
                            <div>
                              <dt>Monthly net</dt>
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
                ? "Analyzing your finances…"
                : "Reading your ledger…"}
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
        <p className="assistant-disclaimer">
          Chat remembers up to eight recent questions in this view. AI
          explanations can be incomplete; projections are conditional, not
          guaranteed.
        </p>
      </div>
      <aside className="assistant-settings" aria-label="Assistant settings">
        <h3>
          <ShieldCheck size={19} /> Privacy & model
        </h3>
        <p>
          Verified projections and local recommendations use your saved ledger
          and run without an external AI service.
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
          <p>Optional AI model not configured. Local analytics is ready.</p>
        ) : (
          <p>
            When enabled, your question, up to four recent questions, budget
            names, summary amounts and any verified calculation may be sent to
            OpenAI. API usage may incur charges. Do not enter sensitive
            identifiers.
          </p>
        )}
        <div className="assistant-readonly">
          <ShieldCheck size={16} /> Cannot modify your financial records.
        </div>
      </aside>
    </section>
  );
}
