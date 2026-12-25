import { cents, nextDueDate, type Ledger } from "./ledger";

// Recorded scheduled and recurring cash flows. Matching uses date, budget, direction and cents.
export function recordedCommitments(
  ledger: Ledger,
  day: string,
  end: string,
  scope?: string,
) {
  let scheduledIncomeCents = 0,
    scheduledExpenseCents = 0,
    recurringIncomeCents = 0,
    recurringExpenseCents = 0;
  let matchedOccurrences = 0,
    overdueBills = 0,
    unassignedBills = 0,
    iterations = 0;
  const matching = new Map<string, number>();
  const key = (date: string, budget: string, type: string, amount: number) =>
    JSON.stringify([date, budget, type, amount]);
  for (const t of ledger.transactions) {
    if (t.date <= day || t.date > end || (scope && t.budget !== scope))
      continue;
    const amount = cents(t.amount);
    if (t.type === "profit") scheduledIncomeCents += amount;
    else scheduledExpenseCents += amount;
    const k = key(t.date, t.budget, t.type, amount);
    matching.set(k, (matching.get(k) ?? 0) + 1);
  }
  for (const bill of ledger.bills) {
    if (scope && bill.budget !== scope) {
      if (!bill.budget) unassignedBills++;
      continue;
    }
    let due = bill.dueDate;
    if (!due) continue;
    // An overdue occurrence is unresolved, not automatically assumed paid or repeated.
    if (due < day) {
      overdueBills++;
      continue;
    }
    const amount = cents(bill.amount);
    while (due <= end) {
      if (++iterations > 150000)
        throw new Error(
          "Too many recurring occurrences. Choose a shorter projection period.",
        );
      const k = bill.budget && key(due, bill.budget, bill.type, amount);
      if (k && (matching.get(k) ?? 0) > 0) {
        matching.set(k, matching.get(k)! - 1);
        matchedOccurrences++;
      } else if (bill.type === "profit") recurringIncomeCents += amount;
      else recurringExpenseCents += amount;
      due = nextDueDate(due, bill.frequency, bill.anchorDate || bill.dueDate);
    }
  }
  if (
    ![
      scheduledIncomeCents,
      scheduledExpenseCents,
      recurringIncomeCents,
      recurringExpenseCents,
    ].every(Number.isSafeInteger)
  )
    throw new Error("Recorded commitment amounts exceed the supported range.");
  return {
    scheduledIncomeCents,
    scheduledExpenseCents,
    recurringIncomeCents,
    recurringExpenseCents,
    matchedOccurrences,
    overdueBills,
    unassignedBills,
  };
}
