import { useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Wallet,
  CalendarDays,
} from "lucide-react";
import { formatCurrency, formatLedgerDate } from "../utils";
import { monthlyCashflow, weeklyCashflow } from "../domain/cashflow";

type Cashflow = ReturnType<typeof monthlyCashflow>;

export default function DashboardOverview({
  balance,
  budgetCount,
  cashflow,
  weekly,
}: {
  balance: number;
  budgetCount: number;
  cashflow: Cashflow;
  weekly: ReturnType<typeof weeklyCashflow>;
}) {
  const [range, setRange] = useState<"week" | "month">("month");
  const [selected, setSelected] = useState<string | null>(null);
  const { incomeCents, spendingCents, netCents, periods } =
    range === "week" ? weekly : cashflow;
  const month = cashflow.month;
  const selectedPeriod = periods.find((p) => p.label === selected);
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
          <p className="hero-note">
            Recorded funds across budgets · not a verified bank balance
          </p>
          <div className="hero-footer">
            <div>
              <span className="hero-footer-label">Active budgets</span>
              <span className="hero-footer-number">{budgetCount}</span>
            </div>
            <div className="hero-footer-right">
              <span className="hero-footer-label">Balance as of</span>
              <span className="hero-footer-date">
                <CalendarDays size={14} aria-hidden="true" />{" "}
                {formatLedgerDate(cashflow.day)}
              </span>
            </div>
          </div>
        </div>
      </article>
      <article className="cashflow-panel">
        <header className="cashflow-heading">
          <div>
            <h3 className="panel-title">Cash flow</h3>
            <p className="panel-subtitle">
              {range === "week"
                ? `${formatLedgerDate(weekly.start, true)} – ${formatLedgerDate(weekly.day, true)}`
                : monthLabel}{" "}
              · posted transactions
            </p>
          </div>
          <span
            className={`cashflow-net ${netCents < 0 ? "cashflow-net-negative" : ""}`}
          >
            Net {netCents > 0 ? "+" : ""}
            {formatCurrency(netCents / 100)}
          </span>
        </header>
        <div
          className="cashflow-controls"
          role="group"
          aria-label="Cash flow range"
        >
          {(["week", "month"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={range === option}
              onClick={() => {
                setRange(option);
                setSelected(null);
              }}
            >
              {option === "week" ? "This week" : "This month"}
            </button>
          ))}
        </div>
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
            >
              {periods.map((period) => (
                <button
                  type="button"
                  key={period.label}
                  className="cashflow-column"
                  aria-pressed={selected === period.label}
                  onClick={() =>
                    setSelected(period.label === selected ? null : period.label)
                  }
                  aria-label={`${period.label}: income ${formatCurrency(period.incomeCents / 100)}, spending ${formatCurrency(period.spendingCents / 100)}`}
                >
                  <span className="cashflow-bars" aria-hidden="true">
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
                  </span>
                  <span className="cashflow-period">{period.label}</span>
                </button>
              ))}
            </div>
            <figcaption className="cashflow-caption" aria-live="polite">
              {selectedPeriod
                ? `${selectedPeriod.label}: Income ${formatCurrency(selectedPeriod.incomeCents / 100)} · Spending ${formatCurrency(selectedPeriod.spendingCents / 100)}`
                : `${range === "week" ? "Days of the week" : "Days of the month"} · Select a period for details · Scale 0 to ${formatCurrency(max / 100)}`}
            </figcaption>
          </figure>
        ) : (
          <p className="cashflow-empty">
            No posted income or spending this{" "}
            {range === "week" ? "week" : "month"}.
          </p>
        )}
      </article>
    </section>
  );
}
