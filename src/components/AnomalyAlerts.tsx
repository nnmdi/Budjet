import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown } from "lucide-react";
import type { Transaction } from "../types";
import { detectPurchaseSpikes } from "../domain/anomaly";
import { formatCurrency, formatLedgerDate } from "../utils";

export default function AnomalyAlerts({
  transactions,
  timeZone,
}: {
  transactions: Transaction[];
  timeZone: string;
}) {
  const result = useMemo(
    () => detectPurchaseSpikes(transactions, timeZone),
    [transactions, timeZone],
  );
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [expanded, setExpanded] = useState(false);
  const alerts = result.alerts.filter(
    (a) => !dismissed.includes(a.transaction.id),
  );
  return (
    <section
      className="bg-white rounded-xl border border-slate-200 p-5 space-y-3"
      aria-label="Unusual purchase checks"
    >
      <div className="flex gap-3 items-start">
        {alerts.length ? (
          <AlertTriangle size={20} className="text-amber-700 shrink-0" />
        ) : (
          <CheckCircle2 size={20} className="text-brand-700 shrink-0" />
        )}
        <div className="flex-1">
          <h3 className="font-bold">Unusual purchase checks</h3>
          <p className="text-sm text-slate-600">
            {alerts.length
              ? `${alerts.length} purchase${alerts.length === 1 ? "" : "s"} worth reviewing.`
              : result.evaluated
                ? "No unusual purchases found among eligible records."
                : "Not enough earlier purchases to establish a typical amount."}{" "}
            Amounts are compared with at least five earlier purchases in the
            same budget; a flag is not evidence of fraud.
          </p>
        </div>
        {!!alerts.length && (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((x) => !x)}
            className="text-brand-700 flex items-center gap-1 text-sm font-semibold"
          >
            {expanded ? "Hide" : "Review"} <ChevronDown size={16} />
          </button>
        )}
      </div>
      {expanded &&
        alerts
          .slice(0, 20)
          .map(({ transaction: t, medianCents, priorCount, ratio }) => (
            <div
              key={t.id}
              className="border-t border-slate-200 pt-3 flex flex-wrap gap-2 justify-between items-start"
            >
              <div>
                <p className="font-semibold">
                  {t.description || t.budget} · {formatCurrency(t.amount)}
                </p>
                <p className="text-sm text-slate-600">
                  {formatLedgerDate(t.date)} · {t.budget} · {ratio.toFixed(1)}×
                  the typical amount ({formatCurrency(medianCents / 100)}, from{" "}
                  {priorCount} earlier purchases).
                </p>
              </div>
              <button
                onClick={() => setDismissed((old) => [...old, t.id])}
                className="text-sm text-brand-700 font-semibold"
              >
                Dismiss
              </button>
            </div>
          ))}
      {expanded && alerts.length > 20 && (
        <p className="text-sm text-slate-600">
          Showing 20 most recent flags. Dismiss reviewed items to see more.
        </p>
      )}
    </section>
  );
}
