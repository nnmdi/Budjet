import {
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileSpreadsheet,
  UploadCloud,
} from "lucide-react";
import { parseCSV } from "../domain/csv";
import {
  detectStatementMapping,
  parseStatement,
  planStatementImport,
  importReport,
  importedSources,
  statementTransactions,
  type ImportReport,
  type StatementMapping,
  type StatementRow,
} from "../domain/statement-import";
import type { Transaction } from "../types";
import { formatCurrency } from "../utils";

interface Props {
  existingBudgets: string[];
  existingTransactions: Transaction[];
  existingAccounts?: string[];
  onImportComplete: (
    transactions: Transaction[],
    report: ImportReport,
  ) => Promise<boolean>;
  onCancel: () => void;
}

const labels: Record<keyof StatementMapping, string> = {
  date: "Date column",
  description: "Description column",
  amount: "Amount column",
  type: "Credit/debit column (optional)",
  budget: "Budget column (optional)",
};
const field =
  "w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-900 disabled:opacity-50";
const secondary =
  "rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50";
const money = (n: number) => formatCurrency(n / 100);

export default function ImportTransactions({
  existingBudgets,
  existingTransactions,
  existingAccounts,
  onImportComplete,
  onCancel,
}: Props) {
  const [file, setFile] = useState<{
    name: string;
    headers: string[];
    records: string[][];
  } | null>(null);
  const [mapping, setMapping] = useState<StatementMapping>({
    date: -1,
    description: -1,
    amount: -1,
    type: -1,
    budget: -1,
  });
  const [positiveIsExpense, setPositiveIsExpense] = useState(false);
  const [rows, setRows] = useState<StatementRow[]>([]);
  const [issues, setIssues] = useState<{ record: number; message: string }[]>(
    [],
  );
  const [mappingError, setMappingError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [receipt, setReceipt] = useState<ImportReport | null>(null);
  const [page, setPage] = useState(0);
  const [sourceAccount, setSourceAccount] = useState("");
  const [legacyAcknowledged, setLegacyAcknowledged] = useState(false);
  const sources = useMemo(
    () =>
      [
        ...new Set([
          ...(existingAccounts ?? []),
          ...importedSources(existingTransactions).map((s) => s.account),
        ]),
      ].sort(),
    [existingTransactions, existingAccounts],
  );
  const input = useRef<HTMLInputElement>(null);
  const readGeneration = useRef(0);
  const submitting = useRef(false);
  const pageSize = 50;

  const parse = (
    next: NonNullable<typeof file>,
    m: StatementMapping,
    expenseConvention: boolean,
  ) => {
    const result = parseStatement(
      next.headers,
      next.records,
      m,
      expenseConvention,
    );
    setRows(result.rows);
    setIssues(result.issues);
    setMappingError(result.mappingError || "");
    setPage(0);
    setLegacyAcknowledged(false);
    setError("");
  };

  const load = async (selected?: File) => {
    if (!selected || submitting.current) return;
    const generation = ++readGeneration.current;
    setFile(null);
    setSourceAccount("");
    setLegacyAcknowledged(false);
    setRows([]);
    setIssues([]);
    setMappingError("");
    setReceipt(null);
    setError("");
    setReading(true);
    try {
      if (selected.size > 10_000_000)
        throw new Error("CSV exceeds the 10 MB limit.");
      const table = parseCSV(await selected.text());
      if (generation !== readGeneration.current) return;
      if (table.length < 2)
        throw new Error("CSV needs a header and at least one data record.");
      const next = {
        name: selected.name,
        headers: table[0],
        records: table.slice(1),
      };
      const m = detectStatementMapping(next.headers);
      setFile(next);
      setMapping(m);
      parse(next, m, positiveIsExpense);
    } catch (e) {
      if (generation === readGeneration.current) setError((e as Error).message);
    } finally {
      if (generation === readGeneration.current) setReading(false);
    }
  };
  const clear = () => {
    ++readGeneration.current;
    setFile(null);
    setSourceAccount("");
    setLegacyAcknowledged(false);
    setRows([]);
    setIssues([]);
    setMappingError("");
    setError("");
    setReceipt(null);
    setReading(false);
    if (input.current) input.current.value = "";
  };
  const changeFile = (e: ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    e.target.value = "";
    void load(selected);
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    void load(e.dataTransfer.files[0]);
  };
  const revise = (record: number, update: Partial<StatementRow>) => {
    setError("");
    setLegacyAcknowledged(false);
    setRows((previous) =>
      previous.map((r) => (r.record === record ? { ...r, ...update } : r)),
    );
  };
  const preview = useMemo(() => {
    if (!file || mappingError || issues.length || !sourceAccount.trim())
      return { plan: null, error: "" };
    try {
      // Preview IDs are never stored; commit assigns random IDs.
      const items = statementTransactions(
        rows,
        (n) => `preview-statement-${n}`,
        { account: sourceAccount, batch: "preview" },
      );
      return {
        plan: planStatementImport(existingTransactions, items, existingBudgets),
        error: "",
      };
    } catch (e) {
      return { plan: null, error: (e as Error).message };
    }
  }, [
    file,
    mappingError,
    issues,
    rows,
    existingTransactions,
    existingBudgets,
    sourceAccount,
  ]);

  const commit = async () => {
    if (
      !preview.plan ||
      preview.plan.selected.rows === 0 ||
      submitting.current ||
      (preview.plan.possibleLegacyMatches > 0 && !legacyAcknowledged)
    )
      return;
    const report = importReport(preview.plan);
    if (report.inserted.rows === 0) {
      setReceipt(report);
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const items = statementTransactions(
        rows,
        () => `tx-${crypto.randomUUID()}`,
        { account: sourceAccount, batch: crypto.randomUUID() },
      );
      if (await onImportComplete(items, report)) setReceipt(report);
      else
        setError(
          "Save not confirmed. Your preview is still here. Reload the latest workspace before retrying.",
        );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  const report = receipt ?? (preview.plan && importReport(preview.plan));
  const excluded = rows.filter((r) => r.excluded).length;
  const duplicateRecords = useMemo(() => {
    const selected = rows.filter((r) => !r.excluded);
    return new Set(
      (preview.plan?.duplicateIndexes ?? []).map((i) => selected[i].record),
    );
  }, [rows, preview.plan]);
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));

  return (
    <section
      id="import-module-panel"
      className="rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 space-y-5"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h3 className="flex items-center gap-2 text-lg font-bold">
            <FileSpreadsheet className="w-5 h-5 text-brand-700" /> Import bank
            statement
          </h3>
          <p className="text-sm text-slate-600 mt-1">
            Review your CSV before saving transactions. The original file stays
            in your browser.
          </p>
        </div>
        <button
          type="button"
          className={secondary}
          onClick={onCancel}
          disabled={busy}
        >
          <ArrowLeft className="inline w-4 h-4 mr-1" /> Back to transactions
        </button>
      </header>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </p>
      )}
      {receipt ? (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-2"
        >
          <h4 className="font-bold flex items-center gap-2">
            <CheckCircle2 className="w-5 h-5 text-emerald-700" />
            {receipt.inserted.rows ? "Import applied" : "No new transactions"}
          </h4>
          <p className="text-sm">
            {receipt.inserted.rows} added · {receipt.duplicates.rows} matching
            records skipped. Net imported amount:{" "}
            {money(receipt.inserted.netCents)}.
          </p>
          <p className="text-sm">
            Future-dated entries are scheduled, not part of your current
            balance.
          </p>
          <div className="flex gap-2">
            <button className={secondary} onClick={clear}>
              Import another file
            </button>
            <button className={secondary} onClick={onCancel}>
              View transactions
            </button>
          </div>
        </div>
      ) : !file ? (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={drop}
          className="rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 p-8 text-center space-y-3"
        >
          <UploadCloud className="mx-auto w-9 h-9 text-brand-700" />
          <label htmlFor="statement-file" className="block font-semibold">
            Choose a CSV statement
          </label>
          <input
            ref={input}
            id="statement-file"
            type="file"
            accept=".csv,text/csv"
            onChange={changeFile}
            disabled={reading}
            className="max-w-full text-sm"
          />
          <p className="text-xs text-slate-600">
            {reading
              ? "Reading file…"
              : "Up to 10 MB and 50,000 data records. Dates, descriptions and amounts are required."}
          </p>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-medium truncate">
              {file.name} · {file.records.length} data records
            </p>
            <button
              type="button"
              className={secondary}
              onClick={clear}
              disabled={busy}
            >
              Clear file
            </button>
          </div>
          <fieldset disabled={busy} className="space-y-3">
            <legend className="font-semibold">Map statement columns</legend>
            <label className="block text-sm font-medium">
              Source account nickname
              <input
                className={field}
                list="statement-sources"
                value={sourceAccount}
                maxLength={80}
                onChange={(e) => {
                  setSourceAccount(e.target.value);
                  setLegacyAcknowledged(false);
                }}
                placeholder="e.g. Main checking"
              />
            </label>
            <datalist id="statement-sources">
              {sources.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
            <p className="text-xs text-slate-600">
              Use the same nickname for repeat imports from this account. Do not
              enter account numbers or credentials.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {(Object.keys(labels) as (keyof StatementMapping)[]).map(
                (key) => (
                  <label key={key} className="text-sm text-slate-700">
                    {labels[key]}
                    <select
                      className={field}
                      value={mapping[key]}
                      onChange={(e) => {
                        const next = {
                          ...mapping,
                          [key]: Number(e.target.value),
                        };
                        setMapping(next);
                        parse(file, next, positiveIsExpense);
                      }}
                    >
                      <option value={-1}>Not selected</option>
                      {file.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {h || `Column ${i + 1}`} (column {i + 1})
                        </option>
                      ))}
                    </select>
                  </label>
                ),
              )}
            </div>
            <label className="flex gap-2 items-start text-sm">
              <input
                type="checkbox"
                checked={positiveIsExpense}
                onChange={(e) => {
                  setPositiveIsExpense(e.target.checked);
                  parse(file, mapping, e.target.checked);
                }}
              />{" "}
              Positive amounts are expenses (for credit cards). Explicit
              credit/debit types take precedence.
            </label>
            <p className="text-xs text-slate-500">
              Changing the mapping reprocesses the file and resets row edits.
              Without a budget column, records start in General. You can change
              their budgets below.
            </p>
          </fieldset>
          {(mappingError || issues.length > 0) && (
            <div
              role="alert"
              className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm space-y-1"
            >
              <p className="font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" />
                {mappingError ||
                  `${issues.length} rejected record(s) — import blocked`}
              </p>
              {!mappingError && (
                <>
                  <p>
                    Correct the column mapping or source file before importing.
                    Nothing has been saved.
                  </p>
                  <ul className="list-disc pl-5">
                    {issues.slice(0, 8).map((i) => (
                      <li key={i.record}>
                        Record {i.record}: {i.message}
                      </li>
                    ))}
                  </ul>
                  {issues.length > 8 && <p>Showing the first eight issues.</p>}
                </>
              )}
            </div>
          )}
          {preview.error && (
            <p role="alert" className="text-sm text-red-700">
              {preview.error}
            </p>
          )}
          {report && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
              <h4 className="font-semibold">Import reconciliation</h4>
              <p className="text-sm">
                {file.records.length} source records · {excluded} excluded ·{" "}
                {report.selected.rows} selected · {report.duplicates.rows}{" "}
                matching records · <strong>{report.inserted.rows} new</strong>
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-right">
                  <thead>
                    <tr className="text-slate-600">
                      <th className="text-left">Amount</th>
                      <th>Selected</th>
                      <th>Skipped</th>
                      <th>New</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(
                      [
                        ["Income", "incomeCents"],
                        ["Expenses", "expenseCents"],
                        ["Net", "netCents"],
                      ] as const
                    ).map(([label, key]) => (
                      <tr key={key} className="border-t border-slate-200">
                        <th className="py-2 text-left font-medium">{label}</th>
                        <td>{money(report.selected[key])}</td>
                        <td>{money(report.duplicates[key])}</td>
                        <td className="font-semibold">
                          {money(report.inserted[key])}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-slate-600">
                Matches use the source nickname and original normalized date,
                direction, amount and description—not the destination budget.
                Review matches carefully. Net imported amounts include scheduled
                entries.
              </p>
              {report.possibleLegacyMatches > 0 && (
                <label className="flex gap-2 items-start rounded-lg bg-amber-50 p-3 text-sm">
                  <input
                    type="checkbox"
                    checked={legacyAcknowledged}
                    disabled={busy}
                    onChange={(e) => setLegacyAcknowledged(e.target.checked)}
                  />
                  {report.possibleLegacyMatches} new record(s) resemble older
                  transactions without source information. Review them to avoid
                  duplicates. I confirm that the selected new records should be
                  added.
                </label>
              )}
              {report.newBudgets.length > 0 && (
                <p className="text-sm">
                  New tracking categories (no opening funds assumed):{" "}
                  {report.newBudgets.join(", ")}.
                </p>
              )}
            </div>
          )}
          {rows.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-semibold">Review records</h4>
                <span className="text-xs text-slate-600">
                  Page {page + 1} of {pageCount}
                </span>
              </div>
              <div className="overflow-auto rounded-lg border border-slate-200 max-h-[420px]">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 sticky top-0">
                    <tr>
                      {[
                        "Include",
                        "Date",
                        "Description",
                        "Budget",
                        "Direction",
                        "Amount",
                        "Result",
                      ].map((h) => (
                        <th key={h} className="p-2">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows
                      .slice(page * pageSize, (page + 1) * pageSize)
                      .map((r) => (
                        <tr
                          key={r.record}
                          className="border-t border-slate-100"
                        >
                          <td className="p-2">
                            <input
                              aria-label={`Include record ${r.record}`}
                              type="checkbox"
                              checked={!r.excluded}
                              disabled={busy}
                              onChange={(e) =>
                                revise(r.record, {
                                  excluded: !e.target.checked,
                                })
                              }
                            />
                          </td>
                          <td className="whitespace-nowrap p-2">{r.date}</td>
                          <td className="p-2 min-w-40">
                            <input
                              aria-label={`Description record ${r.record}`}
                              className={field}
                              value={r.description}
                              disabled={busy || r.excluded}
                              onChange={(e) =>
                                revise(r.record, {
                                  description: e.target.value,
                                })
                              }
                            />
                          </td>
                          <td className="p-2 min-w-36">
                            <input
                              aria-label={`Budget record ${r.record}`}
                              list="import-budget-names"
                              className={field}
                              value={r.budget}
                              disabled={busy || r.excluded}
                              onChange={(e) =>
                                revise(r.record, { budget: e.target.value })
                              }
                            />
                          </td>
                          <td className="p-2">
                            <select
                              aria-label={`Direction record ${r.record}`}
                              className={field}
                              value={r.type}
                              disabled={busy || r.excluded}
                              onChange={(e) =>
                                revise(r.record, {
                                  type: e.target.value as StatementRow["type"],
                                })
                              }
                            >
                              <option value="profit">Income</option>
                              <option value="expense">Expense</option>
                            </select>
                          </td>
                          <td className="p-2 min-w-24">
                            <input
                              aria-label={`Amount record ${r.record}`}
                              inputMode="decimal"
                              className={field}
                              value={r.amount}
                              disabled={busy || r.excluded}
                              onChange={(e) =>
                                revise(r.record, { amount: e.target.value })
                              }
                            />
                          </td>
                          <td className="p-2 whitespace-nowrap text-xs">
                            {r.excluded
                              ? "Excluded"
                              : !preview.plan
                                ? "Not validated"
                                : duplicateRecords.has(r.record)
                                  ? "Match (skip)"
                                  : "New"}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              <datalist id="import-budget-names">
                {existingBudgets.map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
              <div className="flex justify-end gap-2">
                <button
                  className={secondary}
                  disabled={busy || page === 0}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </button>
                <button
                  className={secondary}
                  disabled={busy || page + 1 >= pageCount}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          )}
          <div className="flex justify-end">
            <button
              type="button"
              className="rounded-lg bg-brand-700 px-5 py-3 text-white font-semibold disabled:opacity-50"
              disabled={
                busy ||
                !preview.plan ||
                !preview.plan.selected.rows ||
                (preview.plan.possibleLegacyMatches > 0 && !legacyAcknowledged)
              }
              onClick={commit}
            >
              {busy ? "Saving…" : "Confirm import"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
