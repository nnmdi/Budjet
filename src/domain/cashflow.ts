import { cents, dateOnly, isPosted, todayIn } from "./ledger";
import type { Transaction } from "../types";

export interface CashflowPeriod {
  label: string;
  incomeCents: number;
  spendingCents: number;
}

/** Calendar-month cash flow from posted entries only. Opening balances are not income. */
export function monthlyCashflow(
  transactions: Transaction[],
  timeZone: string,
  now = new Date(),
) {
  const day = todayIn(timeZone, now);
  const month = day.slice(0, 7);
  const [year, monthNumber] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const today = Number(day.slice(8));
  // Display only elapsed calendar periods, not empty future periods.
  const periods: CashflowPeriod[] = Array.from(
    { length: Math.ceil(today / 7) },
    (_, i) => ({
      label:
        i * 7 + 1 === Math.min((i + 1) * 7, today, daysInMonth)
          ? String(i * 7 + 1)
          : `${i * 7 + 1}–${Math.min((i + 1) * 7, today, daysInMonth)}`,
      incomeCents: 0,
      spendingCents: 0,
    }),
  );
  for (const tx of transactions) {
    const date = dateOnly(tx.date);
    if (date.slice(0, 7) !== month || date > day || !isPosted(tx, day))
      continue;
    const period = periods[Math.floor((Number(date.slice(8)) - 1) / 7)];
    period[tx.type === "profit" ? "incomeCents" : "spendingCents"] += cents(
      tx.amount,
    );
  }
  const incomeCents = periods.reduce(
    (sum, period) => sum + period.incomeCents,
    0,
  );
  const spendingCents = periods.reduce(
    (sum, period) => sum + period.spendingCents,
    0,
  );
  return {
    month,
    day,
    periods,
    incomeCents,
    spendingCents,
    netCents: incomeCents - spendingCents,
  };
}

// Monday-start calendar week, with daily buckets through the ledger's current day.
export function weeklyCashflow(
  transactions: Transaction[],
  timeZone: string,
  now = new Date(),
) {
  const day = todayIn(timeZone, now);
  const end = new Date(day + "T00:00:00Z");
  const start = new Date(end);
  start.setUTCDate(end.getUTCDate() - ((end.getUTCDay() + 6) % 7));
  const dates: string[] = [];
  for (const d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    dates.push(d.toISOString().slice(0, 10));
  }
  const periods: CashflowPeriod[] = dates.map((date) => ({
    label: new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      timeZone: "UTC",
    }).format(new Date(date + "T00:00:00Z")),
    incomeCents: 0,
    spendingCents: 0,
  }));
  for (const tx of transactions) {
    const date = dateOnly(tx.date);
    const index = dates.indexOf(date);
    if (index < 0 || !isPosted(tx, day)) continue;
    periods[index][tx.type === "profit" ? "incomeCents" : "spendingCents"] +=
      cents(tx.amount);
  }
  const incomeCents = periods.reduce((sum, p) => sum + p.incomeCents, 0);
  const spendingCents = periods.reduce((sum, p) => sum + p.spendingCents, 0);
  return {
    day,
    start: dates[0],
    periods,
    incomeCents,
    spendingCents,
    netCents: incomeCents - spendingCents,
  };
}
