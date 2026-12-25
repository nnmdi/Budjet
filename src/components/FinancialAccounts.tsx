import { useState } from "react";
import { ArrowRightLeft, Landmark, Plus } from "lucide-react";
import {
  financialAccountSummaries,
  setFinancialAccount,
  transferBudgetFunds,
  removeBudgetTransfer,
  type Ledger,
} from "../domain/ledger";

const usd = (cents: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    cents / 100,
  );
const input =
  "w-full rounded-lg border border-slate-200 bg-white p-2.5 text-sm";
const panel = "rounded-2xl border border-slate-200 bg-white p-5 space-y-4";
const button =
  "rounded-lg bg-brand-700 px-4 py-2.5 font-semibold text-white disabled:opacity-50";

export default function FinancialAccounts({
  ledger,
  edit,
  busy,
}: {
  ledger: Ledger;
  edit: (transform: (current: Ledger) => Ledger) => Promise<boolean>;
  busy: boolean;
}) {
  const [nickname, setNickname] = useState("");
  const [opening, setOpening] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const accounts = financialAccountSummaries(ledger);
  const budgets = Object.values(ledger.budgets);
  const names = new Map(budgets.map((b) => [b.id, b.name]));
  const unassigned = ledger.transactions.filter((t) => !t.accountId).length;
  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className={panel}>
        <div className="flex items-center gap-2">
          <Landmark className="text-brand-700" />
          <h3 className="text-xl font-bold">Financial accounts</h3>
        </div>
        <p className="text-sm text-slate-600">
          Track recorded activity by account. These are manual records, not
          connected bank balances. Account totals are not added to your budget
          total.
        </p>
        {unassigned > 0 && (
          <p className="text-sm text-slate-600">
            {unassigned} transaction{unassigned === 1 ? "" : "s"} without an
            account. They still count in your budgets.
          </p>
        )}
        <div className="grid gap-3 md:grid-cols-2">
          {accounts.map((a) => (
            <article
              key={a.id}
              className="rounded-xl border border-slate-200 p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <h4 className="font-bold break-words">{a.nickname}</h4>
                <button
                  className="text-brand-700 text-sm font-semibold"
                  onClick={() => {
                    setEditing(a.id);
                    setNickname(a.nickname);
                    setOpening(
                      a.openingBalanceCents === undefined
                        ? ""
                        : String(a.openingBalanceCents / 100),
                    );
                  }}
                >
                  Edit starting balance
                </button>
              </div>
              <div>
                <p className="text-sm text-slate-600">
                  {a.estimatedBalance === undefined
                    ? "Recorded net activity"
                    : "Estimated account balance"}
                </p>
                <p className="text-2xl font-bold">
                  {usd(a.estimatedBalance ?? a.net)}
                </p>
                <p className="text-xs text-slate-600">
                  {a.estimatedBalance === undefined
                    ? "Actual balance unknown · set a starting balance if known."
                    : "Starting balance plus posted entries; incomplete history may change this."}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 text-sm border-t border-slate-100 pt-3">
                <div>
                  <p className="text-slate-600">Recorded income</p>
                  <strong>{usd(a.income)}</strong>
                </div>
                <div>
                  <p className="text-slate-600">Recorded spending</p>
                  <strong>{usd(a.spending)}</strong>
                </div>
              </div>
              <p className="text-xs text-slate-600">{a.rows} posted entries</p>
            </article>
          ))}
        </div>
        {!accounts.length && (
          <p className="text-sm text-slate-600">
            Import a statement with an account nickname, or add an account
            below.
          </p>
        )}
        <form
          className="space-y-3 rounded-xl bg-slate-50 p-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setMessage("");
            const existing = accounts.find(
              (a) =>
                a.nickname ===
                nickname.trim().replace(/\s+/g, " ").toLowerCase(),
            );
            if (!editing && existing) {
              setMessage(
                "That account already exists. Use Edit starting balance.",
              );
              return;
            }
            if (
              await edit((l) =>
                setFinancialAccount(
                  l,
                  nickname,
                  opening.trim() ? Number(opening) : undefined,
                ),
              )
            ) {
              setNickname("");
              setOpening("");
              setEditing(null);
              setMessage("Account saved.");
            }
          }}
        >
          <h4 className="font-semibold flex items-center gap-2">
            <Plus size={16} />
            {editing ? "Set starting balance" : "Add an account"}
          </h4>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-sm font-medium">
              Account nickname
              <input
                className={input}
                value={nickname}
                required
                maxLength={80}
                disabled={!!editing || busy}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="e.g. Checking"
              />
            </label>
            <label className="text-sm font-medium">
              Starting balance ($, optional)
              <input
                className={input}
                type="number"
                step=".01"
                value={opening}
                onChange={(e) => setOpening(e.target.value)}
                placeholder="Unknown"
              />
            </label>
          </div>
          <p className="text-xs text-slate-600">
            Use the same nickname when importing statements. Enter the balance
            before your earliest recorded entry, not today's bank balance.
            Update it if you import older history. Leave blank if unknown. Never
            enter account numbers or passwords.
          </p>
          <button className={button} disabled={busy} type="submit">
            Save account
          </button>
          {editing && (
            <button
              type="button"
              className="ml-3 text-sm"
              onClick={() => {
                setEditing(null);
                setNickname("");
                setOpening("");
              }}
            >
              Cancel
            </button>
          )}
        </form>
      </div>
      <div className={panel}>
        <div className="flex items-center gap-2">
          <ArrowRightLeft className="text-brand-700" />
          <h3 className="text-xl font-bold">Move money between budgets</h3>
        </div>
        <p className="text-sm text-slate-600">
          Allocate existing recorded funds to another budget. This is a budget
          transfer only — it does not verify available cash, move money at a
          bank, or count as income or spending.
        </p>
        {budgets.length < 2 ? (
          <p className="text-sm text-slate-600">
            Create two budgets to make a transfer.
          </p>
        ) : (
          <form
            className="grid gap-3 md:grid-cols-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setMessage("");
              if (
                await edit((l) =>
                  transferBudgetFunds(l, from, to, Number(amount)),
                )
              ) {
                setAmount("");
                setMessage(
                  "Transfer saved. Your total funds and cash flow are unchanged.",
                );
              }
            }}
          >
            <label className="text-sm font-medium">
              From budget
              <select
                required
                className={input}
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              >
                <option value="">Select source</option>
                {budgets.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} · {usd(Math.round(b.balance * 100))}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm font-medium">
              To budget
              <select
                required
                className={input}
                value={to}
                onChange={(e) => setTo(e.target.value)}
              >
                <option value="">Select destination</option>
                {budgets
                  .filter((b) => b.id !== from)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="text-sm font-medium">
              Amount ($)
              <input
                className={input}
                required
                type="number"
                min=".01"
                step=".01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
              />
            </label>
            <div className="md:col-span-3">
              <button
                className={button}
                disabled={
                  busy || !from || !to || from === to || Number(amount) <= 0
                }
              >
                Transfer funds
              </button>
            </div>
          </form>
        )}
        <p className="text-xs text-slate-600">
          A transfer marks both categories as funded budgets. Their available
          balances reflect the allocation.
        </p>
        <h4 className="font-semibold border-t border-slate-200 pt-3">
          Transfer history
        </h4>
        {!ledger.transfers?.length ? (
          <p className="text-sm text-slate-600">No transfers yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {[...ledger.transfers].reverse().map((t) => (
              <li
                key={t.id}
                className="flex items-center justify-between gap-3 py-3 flex-wrap"
              >
                <div>
                  <p className="font-medium">
                    {names.get(t.fromBudgetId)} → {names.get(t.toBudgetId)}
                  </p>
                  <p className="text-xs text-slate-600">
                    {new Date(t.date + "T12:00:00Z").toLocaleDateString(
                      "en-US",
                      {
                        month: "long",
                        day: "numeric",
                        year: "numeric",
                        timeZone: "UTC",
                      },
                    )}
                  </p>
                </div>
                <strong>{usd(t.amountCents)}</strong>
                <button
                  type="button"
                  disabled={busy}
                  className="text-xs text-brand-700 underline"
                  onClick={async () => {
                    if (
                      window.confirm(
                        "Remove this allocation? Both budget balances will be recalculated.",
                      )
                    ) {
                      if (await edit((l) => removeBudgetTransfer(l, t.id)))
                        setMessage("Transfer removed.");
                    }
                  }}
                >
                  Remove transfer
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {message && (
        <p
          role="status"
          className="rounded-lg bg-brand-50 text-brand-700 p-3 text-sm"
        >
          {message}
        </p>
      )}
    </div>
  );
}
