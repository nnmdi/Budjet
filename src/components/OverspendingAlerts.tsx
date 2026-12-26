import { useEffect, useState } from "react";
import { AlertTriangle, ShieldCheck, SlidersHorizontal } from "lucide-react";
import type { Ledger } from "../domain/ledger";
import { budgetKey, spendingStatus } from "../domain/overspending";
import {
  useSpendingPreferences,
  type Preferences,
} from "../hooks/useSpendingPreferences";
import SpendingMeter from "./SpendingMeter";
import { formatCurrency } from "../utils";

export default function OverspendingAlerts({
  ledger,
  scope,
  onReview,
  onOpenSettings,
  defaultSettingsOpen = false,
}: {
  ledger: Ledger;
  scope: string;
  onReview: (budget: string) => void;
  // Overview uses a compact summary and links to the full Budgets panel.
  onOpenSettings?: () => void;
  defaultSettingsOpen?: boolean;
}) {
  const { prefs, save: savePreferences } = useSpendingPreferences(scope);
  const [settings, setSettings] = useState(defaultSettingsOpen);
  const compact = Boolean(onOpenSettings);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);
  const states = spendingStatus(ledger, prefs.rules, now);
  const alerts = states
    .flatMap((s) => s.alerts)
    .filter((a) => !prefs.acknowledged.includes(a.id))
    .sort(
      (a, b) =>
        Number(b.severity === "critical") - Number(a.severity === "critical"),
    );
  const configured = states.filter((s) => s.limit > 0).length;
  function save(next: Preferences) {
    try {
      savePreferences(next);
      setError("");
    } catch {
      setError(
        "Could not save alert settings in this browser. Free browser storage and try again.",
      );
    }
  }
  return (
    <section
      aria-labelledby="overspending-heading"
      className="mb-6 bg-white border border-slate-200 rounded-3xl p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <ShieldCheck className="w-5 h-5 text-brand-700" />
          <div>
            <h3 id="overspending-heading" className="font-bold text-slate-900">
              Spending Guard
            </h3>
            <p className="text-xs text-slate-900">
              {configured} of {states.length} budgets have monthly spending
              limits
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-expanded={compact ? undefined : settings}
          aria-controls={!compact && settings ? "spending-settings" : undefined}
          onClick={onOpenSettings ?? (() => setSettings(!settings))}
          className="flex items-center gap-2 text-xs text-slate-900 border border-slate-200 rounded-xl px-3 py-2 hover:bg-slate-100"
        >
          <SlidersHorizontal className="w-4 h-4" />
          {!compact && settings ? "Close settings" : "Set limits"}
        </button>
      </div>
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="text-sm text-slate-900"
      >
        {alerts.length
          ? `${alerts.length} spending alert${alerts.length === 1 ? " needs" : "s need"} attention.`
          : configured
            ? "No unacknowledged alerts for your configured limits."
            : "Set a monthly limit to get an early warning before spending too much."}
      </div>
      {!compact && configured > 0 && (
        <div className="guard-meter-list">
          {states
            .filter((s) => s.limit > 0)
            .map((s) => (
              <SpendingMeter
                key={s.key}
                name={s.budget.name}
                spent={s.spent}
                limit={s.limit}
                showName
              />
            ))}
        </div>
      )}
      {!compact && alerts.length > 0 && (
        <div className="space-y-3">
          {alerts.map((a) => (
            <article
              key={a.id}
              className={`rounded-2xl border p-4 ${a.severity === "critical" ? "bg-red-50 border-red-500/40" : "bg-amber-50 border-amber-500/30"}`}
            >
              <h4 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {a.severity === "critical"
                  ? "Action needed"
                  : "Heads up"} · {a.title}
              </h4>
              <p className="text-sm text-slate-900 mt-2">{a.message}</p>
              <div className="flex flex-wrap gap-4 mt-3 text-xs">
                <button
                  onClick={() => onReview(a.budget)}
                  className="text-slate-900 underline underline-offset-4"
                >
                  Review {a.budget}
                </button>
                <button
                  className="text-slate-900 underline underline-offset-4"
                  onClick={() =>
                    save({
                      ...prefs,
                      acknowledged: [...prefs.acknowledged, a.id].slice(-500),
                    })
                  }
                >
                  Acknowledge
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
      {!compact && settings && (
        <div
          id="spending-settings"
          className="border-t border-slate-200 pt-4 space-y-4"
        >
          <p className="text-xs text-slate-700">
            Monthly limits reset on the first in {ledger.timeZone}. Only posted
            expenses count; income does not erase spending. Minimum balances
            protect the money left in each budget. A blank or zero limit
            disables that rule.
          </p>
          {!states.length && (
            <p className="text-sm text-slate-900">
              Create a budget first, then set its limits here.
            </p>
          )}
          {states.map((s) => (
            <form
              key={`${s.key}-${s.limit}-${s.reserve}`}
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                const limit = Number(data.get("limit")),
                  reserve = Number(data.get("reserve"));
                if (
                  ![limit, reserve].every(
                    (n) => Number.isFinite(n) && n >= 0 && n <= 1e10,
                  )
                ) {
                  setError("Enter amounts between $0 and $10 billion.");
                  return;
                }
                const key = budgetKey(s.budget);
                save({
                  rules: { ...prefs.rules, [key]: { limit, reserve } },
                  acknowledged: prefs.acknowledged.filter((id) => {
                    try {
                      return JSON.parse(id)[0] !== key;
                    } catch {
                      return false;
                    }
                  }),
                });
              }}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end border border-slate-200 rounded-2xl p-4"
            >
              <div className="min-w-0">
                <p className="font-bold text-slate-900 break-words">
                  {s.budget.name}
                </p>
                <p className="text-xs text-slate-600">
                  Spent this month: {formatCurrency(s.spent / 100)}
                </p>
              </div>
              <label className="text-xs text-slate-700">
                Monthly spending limit ($)
                <input
                  name="limit"
                  type="number"
                  min="0"
                  max="10000000000"
                  step="0.01"
                  defaultValue={s.limit / 100 || ""}
                  placeholder="e.g. 300"
                  className="mt-1 w-full rounded-xl p-2 bg-slate-50 text-slate-900 border border-slate-200"
                />
              </label>
              <label className="text-xs text-slate-700">
                Minimum balance ($)
                <input
                  name="reserve"
                  type="number"
                  min="0"
                  max="10000000000"
                  step="0.01"
                  defaultValue={s.reserve / 100 || ""}
                  placeholder="e.g. 50"
                  className="mt-1 w-full rounded-xl p-2 bg-slate-50 text-slate-900 border border-slate-200"
                />
              </label>
              <button className="bg-brand-700 text-white rounded-xl p-2 text-sm font-bold">
                Save {s.budget.name} limits
              </button>
              {s.limit > 0 && (
                <p className="sm:col-span-2 lg:col-span-4 text-xs text-slate-700">
                  {formatCurrency(s.remaining / 100)} left in this month's limit
                  · about {formatCurrency(s.dailyAllowance / 100)}/day across{" "}
                  {s.daysLeft} remaining days, including today.
                </p>
              )}
            </form>
          ))}
          <p className="text-xs text-slate-600">
            Alerts update while the app is open. Settings and acknowledgements
            stay in this browser for this profile and workspace; they are not
            included in ledger backups. Acknowledged alerts return at a higher
            severity or next month. Pace estimates start after seven days and
            assume the same average spending rate.
          </p>
          <button
            className="text-xs text-slate-900 underline"
            onClick={() => save({ ...prefs, acknowledged: [] })}
          >
            Show acknowledged alerts again
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}
