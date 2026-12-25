import { useMemo, useState } from "react";
import { financialForecast } from "../domain/forecast";
import type { Ledger } from "../domain/ledger";
import { formatCurrency, formatLedgerDate } from "../utils";
import { TrendingUp, CalendarDays, Info } from "lucide-react";

const money = (n: number) => formatCurrency(n / 100);
export default function SmartProjections({ ledger }: { ledger: Ledger }) {
  const [horizon, setHorizon] = useState<7 | 30 | 60 | 90>(30);
  const forecast = useMemo(() => {
    try {
      return financialForecast(ledger, horizon);
    } catch {
      return null;
    }
  }, [ledger, horizon]);
  if (!forecast)
    return (
      <section
        className="bg-white rounded-xl border border-slate-200 p-6"
        role="alert"
      >
        <h2 className="font-bold">Unable to calculate this forecast</h2>
        <p className="text-sm mt-2">
          Check the amounts and dates in your workspace. Your ledger has not
          been changed.
        </p>
      </section>
    );
  const { commitments: c, metrics: m } = forecast;
  return (
    <section className="space-y-5" aria-label="Financial forecasts">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold">Cash flow outlook</h2>
          <p className="text-sm text-slate-600">
            Explore possible balances through{" "}
            {formatLedgerDate(forecast.through)}.
          </p>
        </div>
        <div
          className="flex flex-wrap gap-1 rounded-lg border border-slate-200 p-1 bg-white"
          aria-label="Forecast period"
        >
          {([7, 30, 60, 90] as const).map((n) => (
            <button
              key={n}
              aria-pressed={n === horizon}
              onClick={() => setHorizon(n)}
              className={`px-3 py-2 rounded-md text-sm font-semibold ${n === horizon ? "bg-brand-700 text-white" : "text-slate-700 hover:bg-slate-100"}`}
            >
              {n} days
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <article className="balance-hero rounded-xl p-6 text-white">
          <div className="balance-hero-content">
            <p>Current balance</p>
            <p className="text-3xl font-bold mt-3">
              {money(forecast.balanceCents)}
            </p>
            <p className="text-sm mt-2">
              Posted funds · {formatLedgerDate(forecast.asOf)}
            </p>
          </div>
        </article>
        <article className="bg-white rounded-xl border border-slate-200 p-6">
          <p className="flex gap-2 items-center font-semibold">
            <CalendarDays size={18} /> Recorded commitments
          </p>
          <p className="text-3xl font-bold my-3">
            {money(forecast.recordedBalanceCents)}
          </p>
          <p className="text-sm text-slate-600">
            Scheduled income and bills only.
          </p>
        </article>
        <article className="bg-white rounded-xl border border-slate-200 p-6">
          <p className="flex gap-2 items-center font-semibold">
            <TrendingUp size={18} /> Historical trend
          </p>
          <p className="text-3xl font-bold my-3">
            {forecast.trendBalanceCents === null
              ? "Not enough data"
              : money(forecast.trendBalanceCents)}
          </p>
          <p className="text-sm text-slate-600">
            Based on the last 30 completed days; not added to recorded
            commitments.
          </p>
        </article>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <article className="bg-white rounded-xl border border-slate-200 p-6 space-y-3">
          <h3 className="font-bold text-lg">Recorded cash flow</h3>
          {[
            ["Scheduled income", c.scheduledIncomeCents],
            ["Recurring income", c.recurringIncomeCents],
            ["Scheduled expenses", -c.scheduledExpenseCents],
            ["Recurring expenses", -c.recurringExpenseCents],
          ].map(([label, amount]) => (
            <div
              key={String(label)}
              className="flex justify-between border-b border-slate-100 pb-2"
            >
              <span>{label}</span>
              <strong>{money(Number(amount))}</strong>
            </div>
          ))}
          {c.matchedOccurrences > 0 && (
            <p className="text-sm">
              {c.matchedOccurrences} matching recurring/scheduled occurrences
              counted once.
            </p>
          )}
          {c.overdueBills > 0 && (
            <p className="text-sm text-amber-800">
              {c.overdueBills} unresolved overdue bills excluded; review them
              before relying on this estimate.
            </p>
          )}
        </article>
        <article className="bg-white rounded-xl border border-slate-200 p-6 space-y-3">
          <h3 className="font-bold text-lg">How reliable is the trend?</h3>
          <p className="text-sm">
            {forecast.historyDays} recorded calendar days available (up to 180);{" "}
            {forecast.activeDays} net-active days in the last 30.
          </p>
          {m ? (
            <>
              <p className="text-sm">
                Tested on {m.windows} separate past {horizon}-day periods using
                only data recorded before each period.
              </p>
              <dl className="space-y-2">
                <div className="flex justify-between">
                  <dt>Average absolute error</dt>
                  <dd className="font-semibold">{money(m.maeCents)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Root mean squared error</dt>
                  <dd className="font-semibold">{money(m.rmseCents)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>No-change baseline error</dt>
                  <dd className="font-semibold">{money(m.baselineMaeCents)}</dd>
                </div>
              </dl>
              <p className="text-sm">
                {m.maeCents < m.baselineMaeCents
                  ? "The trend beat the no-change baseline in this backtest."
                  : "The trend did not beat the no-change baseline in this backtest. Treat it cautiously."}
              </p>
            </>
          ) : (
            <p className="text-sm">
              Not enough history for three independent test periods at this
              horizon. Accuracy is not yet measured.
            </p>
          )}
        </article>
      </div>
      <div className="flex gap-3 items-start text-sm text-slate-600">
        <Info className="shrink-0 mt-0.5" size={18} />
        <p>
          Estimates are not guarantees. Missing transactions, incomplete imports
          and balance adjustments can change results. Days without recorded
          activity are treated as zero net change; future entries are not used
          to train the trend. The two outlooks are separate scenarios, not a
          combined prediction.
        </p>
      </div>
    </section>
  );
}
