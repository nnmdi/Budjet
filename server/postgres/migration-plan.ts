import { cents, normalizeLedger, type Ledger } from "../../src/domain/ledger";

// Pure mapping: no database writes. IDs are scoped to the workspace.
export function mapLedger(id: string, raw: Ledger, now: Date) {
  const ledger = normalizeLedger(raw, now);
  return {
    timeZone: ledger.timeZone,
    financial_accounts: (ledger.accounts ?? []).map((a, position) => ({
      ledger_id: id,
      id: a.id,
      nickname: a.nickname,
      opening_balance_cents: a.openingBalanceCents ?? null,
      position,
    })),
    budget_transfers: (ledger.transfers ?? []).map((t, position) => ({
      ledger_id: id,
      id: t.id,
      from_budget_id: t.fromBudgetId,
      to_budget_id: t.toBudgetId,
      amount_cents: t.amountCents,
      date: t.date,
      position,
    })),
    budgets: Object.values(ledger.budgets).map((b, position) => ({
      ledger_id: id,
      id: b.id,
      name: b.name,
      created: b.created,
      opening_balance_cents: b.openingBalanceCents!,
      target_balance_cents:
        b.targetBalance === undefined ? null : cents(b.targetBalance),
      mode: b.mode ?? null,
      position,
    })),
    transactions: ledger.transactions.map((t, position) => ({
      ledger_id: id,
      id: t.id,
      budget_id: ledger.budgets[t.budget].id,
      date: t.date,
      type: t.type,
      amount_cents: cents(t.amount),
      description: t.description,
      recurrence: t.recurrence,
      import_key: t.importKey ?? null,
      account_id: t.accountId ?? null,
      position,
    })),
    bills: ledger.bills.map((b, position) => ({
      ledger_id: id,
      id: b.id,
      budget_id: b.budget ? ledger.budgets[b.budget].id : null,
      name: b.name,
      amount_cents: cents(b.amount),
      frequency: b.frequency,
      type: b.type,
      icon: b.icon,
      due_date: b.dueDate!,
      anchor_date: b.anchorDate!,
      position,
    })),
  };
}
