import type { Transaction } from "../types";
import { cents, todayIn } from "./ledger";
import { offsetDate } from "./forecast";

const median = (a: number[]) => {
  const sorted = [...a].sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
export function detectPurchaseSpikes(
  transactions: Transaction[],
  timeZone: string,
  now = new Date(),
) {
  const day = todayIn(timeZone, now),
    cutoff = offsetDate(day, -180);
  const groups = new Map<string, Transaction[]>();
  for (const t of transactions) {
    if (
      t.type !== "expense" ||
      t.status === "scheduled" ||
      t.date > day ||
      t.date < cutoff
    )
      continue;
    const key = t.budgetId ?? t.budget;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(t);
  }
  const alerts: {
    transaction: Transaction;
    medianCents: number;
    priorCount: number;
    ratio: number;
  }[] = [];
  let evaluated = 0;
  for (const group of groups.values()) {
    group.sort((a, b) => a.date.localeCompare(b.date));
    const prior: Transaction[] = [];
    // A transaction is compared only with earlier dates, not the transaction
    // itself, subsequent data, or other purchases on the same unknown-time date.
    for (let i = 0; i < group.length;) {
      let j = i + 1;
      while (j < group.length && group[j].date === group[i].date) j++;
      const past = prior.slice(-50).map((t) => cents(t.amount));
      if (past.length >= 5) {
        const center = median(past);
        const mad = median(past.map((n) => Math.abs(n - center)));
        const threshold = Math.max(1500, center, 3 * 1.4826 * mad);
        for (let k = i; k < j; k++) {
          const t = group[k],
            amount = cents(t.amount);
          evaluated++;
          if (amount - center >= threshold)
            alerts.push({
              transaction: t,
              medianCents: center,
              priorCount: past.length,
              ratio: amount / center,
            });
        }
      }
      // Bound memory while preserving the preceding 50 transactions.
      for (let k = Math.max(i, j - 50); k < j; k++) prior.push(group[k]);
      if (prior.length > 50) prior.splice(0, prior.length - 50);
      i = j;
    }
  }
  return {
    evaluated,
    alerts: alerts.sort(
      (a, b) =>
        b.transaction.date.localeCompare(a.transaction.date) ||
        b.ratio - a.ratio,
    ),
  };
}
