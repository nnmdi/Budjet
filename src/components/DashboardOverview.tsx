import {
  ArrowDownLeft,
  ArrowUpRight,
  Wallet,
  CalendarDays,
} from "lucide-react";
import { formatCurrency } from "../utils";
import { monthlyCashflow } from "../domain/cashflow";

type Cashflow = ReturnType<typeof monthlyCashflow>;

export default function DashboardOverview({
  balance,
  budgetCount,
  cashflow,
}: {
  balance: number;
  budgetCount: number;
  cashflow: Cashflow;
}) {
  const { incomeCents, spendingCents, netCents, periods, month } = cashflow;
  const monthLabel = new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(month + "-01T00:00:00Z"));
  const max = Math.max(
    1,
    ...periods.flatMap((p) => [p.incomeCents, p.spendingCents]),
  );
  const hasActivity = incomeCents > 0 || spendingCents > 0;
  return (
    <section
      id="dashboard-statistics"
      className="overview-metrics"
      aria-label="Financial overview"
    >
      <article className="balance-hero">
        <div className="balance-hero-content">
          <div className="flex items-center justify-between gap-3">
            <span className="hero-label">
              <Wallet size={17} aria-hidden="true" /> Total balance
            </span>
            <span className="hero-currency">USD</span>
          </div>
          <h3 className="hero-amount">{formatCurrency(balance)}</h3>
          <p className="hero-note">Posted funds across all budgets</p>
          <div className="hero-footer">
            <div>
              <span className="hero-footer-label">Active budgets</span>
              <span className="hero-footer-number">{budgetCount}</span>
            </div>
            <div className="hero-footer-right">
              <span className="hero-footer-label">Balance as of</span>
              <span className="hero-footer-date">
                <CalendarDays size={14} aria-hidden="true" /> {cashflow.day}
              </span>
            </div>
          </div>
        </div>
      </article>
      <article className="cashflow-panel">
        <header className="cashflow-heading">
          <div>
            <h3 className="panel-title">Cash flow</h3>
            <p className="panel-subtitle">{monthLabel} · posted transactions</p>
          </div>
          <span
            className={`cashflow-net ${netCents < 0 ? "cashflow-net-negative" : ""}`}
          >
            Net {netCents > 0 ? "+" : ""}
            {formatCurrency(netCents / 100)}
          </span>
        </header>
        <div className="cashflow-summary">
          <div className="cashflow-kpi">
            <span className="cashflow-kpi-label">
              <ArrowDownLeft size={14} aria-hidden="true" /> Income
            </span>
            <strong>{formatCurrency(incomeCents / 100)}</strong>
          </div>
          <div className="cashflow-kpi cashflow-kpi-expense">
            <span className="cashflow-kpi-label">
              <ArrowUpRight size={14} aria-hidden="true" /> Spending
            </span>
            <strong>{formatCurrency(spendingCents / 100)}</strong>
          </div>
        </div>
        {hasActivity ? (
          <figure className="cashflow-chart">
            <div
              className="cashflow-plot"
              style={{
                gridTemplateColumns: `repeat(${periods.length}, minmax(0, 1fr))`,
              }}
              aria-hidden="true"
            >
              {periods.map((period) => (
                <div
                  key={period.label}
                  className="cashflow-column"
                  title={`Days ${period.label}: income ${formatCurrency(period.incomeCents / 100)}, spending ${formatCurrency(period.spendingCents / 100)}`}
                >
                  <div className="cashflow-bars">
                    <span
                      className="cashflow-bar cashflow-bar-income"
                      style={{ height: `${(period.incomeCents / max) * 100}%` }}
                    />
                    <span
                      className="cashflow-bar cashflow-bar-expense"
                      style={{
                        height: `${(period.spendingCents / max) * 100}%`,
                      }}
                    />
                  </div>
                  <span className="cashflow-period">{period.label}</span>
                </div>
              ))}
            </div>
            <figcaption className="cashflow-caption">
              Days of the month · scale 0 to {formatCurrency(max / 100)}
            </figcaption>
            <ul className="sr-only" aria-label="Cash flow by period">
              {periods.map((period) => (
                <li key={period.label}>
                  Days {period.label}: income{" "}
                  {formatCurrency(period.incomeCents / 100)}, spending{" "}
                  {formatCurrency(period.spendingCents / 100)}
                </li>
              ))}
            </ul>
          </figure>
        ) : (
          <p className="cashflow-empty">
            No posted income or spending this month.
          </p>
        )}
      </article>
    </section>
  );
}
