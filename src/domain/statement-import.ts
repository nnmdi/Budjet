import { moneyFromCSV, dateFromCSV } from "./csv";
import {
  cents,
  dateOnly,
  importFingerprint,
  normalizeLedger,
  todayIn,
  type Ledger,
} from "./ledger";
import type { Transaction } from "../types";
import { encodeStatementLineage, readStatementLineage } from "./import-lineage";

export type StatementMapping = {
  date: number;
  description: number;
  amount: number;
  type: number;
  budget: number;
};
export type StatementRow = {
  record: number;
  date: string;
  description: string;
  amount: string;
  type: "expense" | "profit";
  budget: string;
  excluded: boolean;
  sourceFingerprint?: string;
};
export type StatementIssue = { record: number; message: string };

const aliases: Record<keyof StatementMapping, string[]> = {
  date: [
    "date",
    "transactiondate",
    "postingdate",
    "posteddate",
    "postdate",
    "timestamp",
    "createdat",
  ],
  description: [
    "description",
    "payee",
    "merchant",
    "memo",
    "details",
    "name",
    "transactiondescription",
  ],
  amount: ["amount", "transactionamount", "value", "netamount"],
  type: ["type", "transactiontype", "creditdebit", "debitcredit", "drcr"],
  budget: ["budget", "category", "bucket"],
};

export function detectStatementMapping(headers: string[]): StatementMapping {
  const normalized = headers.map((h) =>
    h.toLowerCase().replace(/[\s_\-\/]/g, ""),
  );
  return Object.fromEntries(
    Object.entries(aliases).map(([key, names]) => {
      const matches = normalized.flatMap((h, i) =>
        names.includes(h) ? [i] : [],
      );
      return [key, matches.length === 1 ? matches[0] : -1];
    }),
  ) as StatementMapping;
}
function budgetName(raw: string) {
  const name = raw.trim();
  if (
    !name ||
    name.length > 120 ||
    ["__proto__", "prototype", "constructor"].includes(name)
  )
    throw new Error("Choose a valid budget name (1–120 characters).");
  return name;
}
function descriptionText(raw: string) {
  const description = raw.trim();
  if (!description || description.length > 500)
    throw new Error("Description must contain 1–500 characters.");
  return description;
}
function transactionType(
  raw: string,
  signed: number,
  positiveIsExpense: boolean,
): Transaction["type"] {
  const value = raw.trim().toLowerCase();
  if (["income", "profit", "credit", "deposit", "in", "cr"].includes(value))
    return "profit";
  if (["expense", "debit", "payment", "out", "charge", "dr"].includes(value))
    return "expense";
  if (value) throw new Error("Unrecognized credit/debit type.");
  return signed > 0 === positiveIsExpense ? "expense" : "profit";
}

export function parseStatement(
  headers: string[],
  records: string[][],
  mapping: StatementMapping,
  positiveIsExpense: boolean,
  suggestBudget: (description: string) => string = () => "General",
): { rows: StatementRow[]; issues: StatementIssue[]; mappingError?: string } {
  const positions = Object.values(mapping).filter((i) => i !== -1);
  if (
    mapping.date < 0 ||
    mapping.description < 0 ||
    mapping.amount < 0 ||
    positions.some(
      (i) => !Number.isInteger(i) || i < 0 || i >= headers.length,
    ) ||
    new Set(positions).size !== positions.length
  )
    return {
      rows: [],
      issues: [],
      mappingError:
        "Map date, description and amount to three distinct columns. Optional columns must also be distinct.",
    };
  const rows: StatementRow[] = [],
    issues: StatementIssue[] = [];
  records.forEach((record, i) => {
    try {
      if (record.length !== headers.length)
        throw new Error(
          "Record has a different number of fields than the header.",
        );
      const signed = moneyFromCSV(record[mapping.amount]);
      const description = descriptionText(record[mapping.description]);
      const date = dateFromCSV(record[mapping.date]);
      const type = transactionType(
        record[mapping.type] ?? "",
        signed,
        positiveIsExpense,
      );
      rows.push({
        record: i + 2,
        date,
        description,
        amount: Math.abs(signed).toFixed(2),
        type,
        sourceFingerprint: JSON.stringify([
          date,
          type,
          cents(Math.abs(signed)),
          description.toLowerCase(),
        ]),
        budget: budgetName(
          record[mapping.budget]?.trim() ||
            suggestBudget(description) ||
            "General",
        ),
        excluded: false,
      });
    } catch (error) {
      issues.push({ record: i + 2, message: (error as Error).message });
    }
  });
  return { rows, issues };
}

export function statementTransactions(
  rows: StatementRow[],
  makeId: (record: number) => string,
  source?: { account: string; batch: string },
): Transaction[] {
  return rows
    .filter((r) => !r.excluded)
    .map((r) => {
      const amount = moneyFromCSV(r.amount);
      if (amount <= 0)
        throw new Error(
          `Record ${r.record}: enter a positive amount and select its direction.`,
        );
      return {
        id: makeId(r.record),
        date: dateOnly(r.date),
        description: descriptionText(r.description),
        amount,
        type: r.type,
        budget: budgetName(r.budget),
        recurrence: "one-time",
        ...(source
          ? {
              importKey: encodeStatementLineage({
                account: source.account,
                batch: source.batch,
                record: r.record,
                fingerprint:
                  r.sourceFingerprint ??
                  JSON.stringify([
                    dateOnly(r.date),
                    r.type,
                    cents(amount),
                    descriptionText(r.description).toLowerCase(),
                  ]),
              }),
            }
          : {}),
      };
    });
}
type Totals = {
  rows: number;
  incomeCents: number;
  expenseCents: number;
  netCents: number;
};
function totals(items: Transaction[]): Totals {
  let incomeCents = 0,
    expenseCents = 0;
  for (const t of items) {
    if (t.type === "profit") incomeCents += cents(t.amount);
    else expenseCents += cents(t.amount);
  }
  if (!Number.isSafeInteger(incomeCents) || !Number.isSafeInteger(expenseCents))
    throw new Error("Statement totals exceed the supported range.");
  return {
    rows: items.length,
    incomeCents,
    expenseCents,
    netCents: incomeCents - expenseCents,
  };
}

// Tagged statements match by account nickname and original normalized source data.
// Older, untagged records match by budget only. Multiplicity preserves repeated purchases.
function fingerprint(t: Transaction) {
  const source = readStatementLineage(t.importKey);
  return source
    ? JSON.stringify(["source", source.account, source.fingerprint])
    : JSON.stringify([
        "legacy",
        importFingerprint({ ...t, budgetId: undefined }),
      ]);
}
export function planStatementImport(
  existing: Transaction[],
  items: Transaction[],
  budgetNames: string[],
) {
  const counts = new Map<string, number>(),
    occurrences = new Map<string, number>();
  const accepted: Transaction[] = [],
    duplicates: Transaction[] = [];
  const duplicateIndexes: number[] = [];
  const legacySignatures = new Set<string>();
  let possibleLegacyMatches = 0;
  const existingIds = new Set(existing.map((t) => t.id));
  const inputIds = new Set<string>();
  for (const t of existing) {
    const key = fingerprint(t);
    if (!readStatementLineage(t.importKey))
      legacySignatures.add(
        JSON.stringify([
          dateOnly(t.date),
          t.type,
          cents(t.amount),
          t.description.trim().toLowerCase(),
        ]),
      );
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  for (const [index, t] of items.entries()) {
    // IDs are assigned in the caller only for the commit, and cannot silently overwrite records.
    if (existingIds.has(t.id) || inputIds.has(t.id))
      throw new Error("Duplicate transaction identity.");
    inputIds.add(t.id);
    const key = fingerprint(t);
    const n = (occurrences.get(key) || 0) + 1;
    occurrences.set(key, n);
    if (n <= (counts.get(key) || 0)) {
      duplicates.push(t);
      duplicateIndexes.push(index);
    } else {
      accepted.push(t);
      const source = readStatementLineage(t.importKey);
      if (source && legacySignatures.has(source.fingerprint))
        possibleLegacyMatches++;
    }
  }
  const existingBudgets = new Set(budgetNames);
  return {
    selected: totals(items),
    inserted: totals(accepted),
    duplicates: totals(duplicates),
    duplicateIndexes,
    possibleLegacyMatches,
    newBudgets: [
      ...new Set(
        accepted.map((t) => t.budget).filter((b) => !existingBudgets.has(b)),
      ),
    ],
    accepted,
  };
}
export type ImportReport = Omit<
  ReturnType<typeof planStatementImport>,
  "accepted"
>;
export function importReport(
  plan: ReturnType<typeof planStatementImport>,
): ImportReport {
  const { accepted, ...report } = plan;
  return report;
}

// Reconcile the preview against the latest serialized workspace before writing.
// New budgets and all transactions are a single normalized snapshot, not a sequence
// of partially successful saves. No file content or file name is stored in the ledger.
export function applyStatementImport(
  state: Ledger,
  items: Transaction[],
  expected: ImportReport,
): Ledger {
  const plan = planStatementImport(
    state.transactions,
    items,
    Object.keys(state.budgets),
  );
  if (JSON.stringify(importReport(plan)) !== JSON.stringify(expected))
    throw new Error(
      "The workspace changed after the preview. Review the import again.",
    );
  if (!plan.accepted.length) return state;
  const budgets = { ...state.budgets };
  const day = todayIn(state.timeZone);
  for (const name of plan.newBudgets) {
    budgetName(name);
    budgets[name] = {
      id: crypto.randomUUID(),
      name,
      created: day,
      balance: 0,
      openingBalanceCents: 0,
    };
  }
  const next = normalizeLedger({
    ...state,
    budgets,
    transactions: [
      ...state.transactions,
      ...plan.accepted.map((t) => {
        const tx = { ...t, budgetId: budgets[t.budget].id };
        return {
          ...tx,
          importKey: readStatementLineage(t.importKey)
            ? t.importKey
            : importFingerprint(tx),
        };
      }),
    ],
  });
  const existingIds = new Set(state.transactions.map((t) => t.id));
  const added = next.transactions.filter((t) => !existingIds.has(t.id));
  if (
    added.length !== plan.accepted.length ||
    JSON.stringify(added.map((t) => t.id)) !==
      JSON.stringify(plan.accepted.map((t) => t.id)) ||
    JSON.stringify(totals(added)) !== JSON.stringify(plan.inserted)
  )
    throw new Error("Statement reconciliation failed. No changes were saved.");
  return next;
}

// Summary of surviving imported rows; deletion/undo may change these counts.
export function importedSources(transactions: Transaction[]) {
  const accounts = new Map<string, { batches: Set<string>; rows: number }>();
  for (const t of transactions) {
    const source = readStatementLineage(t.importKey);
    if (!source) continue;
    const group = accounts.get(source.account) ?? {
      batches: new Set<string>(),
      rows: 0,
    };
    group.batches.add(source.batch);
    group.rows++;
    accounts.set(source.account, group);
  }
  return [...accounts.entries()]
    .map(([account, group]) => ({
      account,
      batches: group.batches.size,
      rows: group.rows,
    }))
    .sort((a, b) => a.account.localeCompare(b.account));
}
