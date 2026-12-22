import type { Budget, Transaction } from "../types.ts";
import { cents, dateOnly, todayIn } from "./ledger.ts";
import { compareAdvisoryScenario, type ScenarioAdjustment } from "./advisoryScenario.ts";

const HISTORY_MONTHS = 3;
type RecordedMonth = { month: string; incomeCents: number; spendingCents: number };
export type RecordedBaseline =
  | { ready: false; months: RecordedMonth[] }
  | { ready: true; months: RecordedMonth[]; startingBalanceCents: number; incomeCents: number; spendingCents: number };

function priorMonth(day: string, offset: number) {
  const [year, month] = day.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 - offset, 1)).toISOString().slice(0, 7);
}

/** Historical planning assumptions, not a validated prediction or a bank sync.
 * Current partial month and scheduled entries are deliberately excluded.
 * A recorded month is not proof of complete bank coverage.
 */
export function recordedBaseline(
  budgets: Record<string, Budget>,
  transactions: readonly Transaction[],
  timeZone: string,
  now = new Date(),
): RecordedBaseline {
  const day = todayIn(timeZone, now);
  const months: RecordedMonth[] = Array.from({ length: HISTORY_MONTHS }, (_, index) => ({
    month: priorMonth(day, HISTORY_MONTHS - index),
    incomeCents: 0,
    spendingCents: 0,
  }));
  const byMonth = new Map(months.map(month => [month.month, month]));
  for (const tx of transactions) {
    if (tx.status === "scheduled" || !Object.hasOwn(budgets, tx.budget)) continue;
    const date = dateOnly(tx.date);
    const month = byMonth.get(date.slice(0, 7));
    if (!month || date > day) continue;
    const value = cents(tx.amount);
    if (value <= 0 || (tx.type !== "profit" && tx.type !== "expense")) continue;
    month[tx.type === "profit" ? "incomeCents" : "spendingCents"] += value;
  }
  if (Object.keys(budgets).length === 0 || months.some(m => m.incomeCents <= 0 || m.spendingCents <= 0)) {
    return { ready: false, months };
  }
  const startingBalanceCents = Object.values(budgets).reduce((sum, b) => sum + cents(b.balance), 0);
  const incomeTotal = months.reduce((sum, m) => sum + m.incomeCents, 0);
  const spendingTotal = months.reduce((sum, m) => sum + m.spendingCents, 0);
  if (![startingBalanceCents, incomeTotal, spendingTotal].every(Number.isSafeInteger)) {
    throw new RangeError("Recorded balances exceed the supported range.");
  }
  return {
    ready: true, months, startingBalanceCents,
    incomeCents: Math.round(incomeTotal / HISTORY_MONTHS),
    spendingCents: Math.round(spendingTotal / HISTORY_MONTHS),
  };
}

export type ScenarioChange = "reduce-spending" | "increase-spending" | "increase-income" | "reduce-income";
export type ScenarioFrequency = "monthly" | "once";

export function projectRecordedScenario(
  baseline: Extract<RecordedBaseline, { ready: true }>,
  months: number,
  amountCents: number,
  change: ScenarioChange,
  frequency: ScenarioFrequency,
) {
  if (!Number.isInteger(months) || months < 1 || months > 36 || !Number.isSafeInteger(amountCents) || amountCents < 0) {
    throw new RangeError("Choose a valid amount and horizon.");
  }
  if (frequency !== "monthly" && frequency !== "once") throw new RangeError("Choose a valid recurrence.");
  let adjustment: ScenarioAdjustment;
  switch (change) {
    case "reduce-spending": adjustment = { spendingDeltaCents: -amountCents }; break;
    case "increase-spending": adjustment = { spendingDeltaCents: amountCents }; break;
    case "increase-income": adjustment = { incomeDeltaCents: amountCents }; break;
    case "reduce-income": adjustment = { incomeDeltaCents: -amountCents }; break;
    default: throw new RangeError("Choose a valid scenario.");
  }
  return compareAdvisoryScenario({
    startingBalanceCents: baseline.startingBalanceCents,
    baseline: Array.from({ length: months }, () => ({ incomeCents: baseline.incomeCents, spendingCents: baseline.spendingCents })),
    adjustments: Array.from({ length: months }, (_, i) => i === 0 || frequency === "monthly" ? adjustment : {}),
  });
}
