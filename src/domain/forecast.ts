import { cents, normalizeLedger, todayIn, type Ledger } from "./ledger";
import { recordedCommitments } from "./commitments";

const DAY = 86400000;
const WINDOW = 30;
const stamp = (date: string) => Date.parse(date + "T00:00:00Z");
export const offsetDate = (date: string, offset: number) =>
  new Date(stamp(date) + offset * DAY).toISOString().slice(0, 10);
const addSafe = (a: number, b: number) => {
  const n = a + b;
  if (!Number.isSafeInteger(n))
    throw new Error("Forecast exceeds the supported money range.");
  return n;
};
const average = (items: number[]) =>
  items.reduce((a, b) => a + b / items.length, 0);

export function financialForecast(
  raw: Ledger,
  horizon: 7 | 30 | 60 | 90,
  now = new Date(),
) {
  const ledger = normalizeLedger(raw, now);
  const asOf = todayIn(ledger.timeZone, now);
  const through = offsetDate(asOf, horizon);
  const balanceCents = Object.values(ledger.budgets).reduce(
    (n, b) => addSafe(n, cents(b.balance)),
    0,
  );
  const from = offsetDate(asOf, -180);
  const changes = new Map<string, number>();
  for (const t of ledger.transactions) {
    if (t.date < from || t.date > asOf || t.status === "scheduled") continue;
    changes.set(
      t.date,
      addSafe(
        changes.get(t.date) ?? 0,
        (t.type === "profit" ? 1 : -1) * cents(t.amount),
      ),
    );
  }
  const earliest = [...changes.keys()].sort()[0];
  const history: { date: string; changeCents: number }[] = [];
  // Today's partial activity is included in the current balance, never training.
  if (earliest)
    for (let date = earliest; date < asOf; date = offsetDate(date, 1))
      history.push({ date, changeCents: changes.get(date) ?? 0 });
  const series = history.map((p) => p.changeCents);
  const eligible = (values: number[]) =>
    values.length >= WINDOW && values.filter((n) => n !== 0).length >= 5;
  const training = series.slice(-WINDOW);
  const meanChange = (values: number[]) =>
    Number(values.reduce((sum, n) => sum + BigInt(n), 0n)) / values.length;
  const dailyTrendCents = eligible(training) ? meanChange(training) : null;
  // Non-overlapping, chronological validation windows; neither training nor
  // validation uses today's incomplete day or any future scheduled transaction.
  const errors: number[] = [],
    baselineErrors: number[] = [];
  for (let i = WINDOW; i + horizon <= series.length; i += horizon) {
    const past = series.slice(i - WINDOW, i);
    if (!eligible(past)) continue;
    const actual = series.slice(i, i + horizon).reduce(addSafe, 0);
    errors.push(meanChange(past) * horizon - actual);
    baselineErrors.push(-actual);
  }
  const metrics =
    errors.length >= 3
      ? {
          windows: errors.length,
          maeCents: Math.round(average(errors.map(Math.abs))),
          rmseCents: Math.round(Math.sqrt(average(errors.map((e) => e * e)))),
          baselineMaeCents: Math.round(average(baselineErrors.map(Math.abs))),
        }
      : null;
  const commitments = recordedCommitments(ledger, asOf, through);
  const recordedBalanceCents = [
    commitments.scheduledIncomeCents,
    commitments.recurringIncomeCents,
    -commitments.scheduledExpenseCents,
    -commitments.recurringExpenseCents,
  ].reduce(addSafe, balanceCents);
  return {
    asOf,
    through,
    horizon,
    balanceCents,
    historyDays: series.length,
    activeDays: training.filter((n) => n !== 0).length,
    dailyTrendCents,
    trendBalanceCents:
      dailyTrendCents === null
        ? null
        : addSafe(balanceCents, Math.round(dailyTrendCents * horizon)),
    recordedBalanceCents,
    commitments,
    metrics,
    validationWindows: errors.length,
  };
}
