import { stringifyCSV } from "../domain/csv";
import type { ImportReport } from "../domain/statement-import";
import {
  ArrowUpRight,
  ArrowDownLeft,
  History as HistoryIcon,
  Smile,
  Trash2,
  Search,
  Download,
  FileText,
  Filter,
  CircleDot,
  BadgeAlert,
  Upload,
} from "lucide-react";
import { useState } from "react";
import { Transaction } from "../types";
import { formatCurrency, formatLedgerDate } from "../utils";
import ImportTransactions from "./ImportTransactions";

interface RecentActivityProps {
  transactions: Transaction[];
  mode: "dashboard" | "budget-view";
  selectedBudgetFilter?: string; // Optional: restrict to a single budget
  onDeleteTransactions?: (ids: string[]) => void;
  onImportTransactions?: (
    importedTx: Transaction[],
    report: ImportReport,
  ) => Promise<boolean>;
  onViewAll?: () => void;
  existingBudgetNames?: string[];
  existingAccounts?: string[];
}

export default function RecentActivity({
  transactions,
  mode,
  selectedBudgetFilter,
  onDeleteTransactions,
  onImportTransactions,
  existingBudgetNames,
  existingAccounts,
  onViewAll,
}: RecentActivityProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isImporting, setIsImporting] = useState(false);

  // Filter based on parent context or search keyword
  const filtered = transactions
    .filter((tx) => {
      // Filter by sub budget if specified
      if (selectedBudgetFilter && tx.budget !== selectedBudgetFilter)
        return false;

      // Filter by search query
      if (searchQuery.trim() !== "") {
        const query = searchQuery.toLowerCase();
        return (
          tx.description.toLowerCase().includes(query) ||
          tx.budget.toLowerCase().includes(query) ||
          tx.amount.toString().includes(query)
        );
      }
      return true;
    })
    // Sort youngest transactions to top
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  // Handle single checklist toggle
  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  // Trigger delete on all checked records
  const handleDeleteSelected = () => {
    if (selectedIds.length > 0 && onDeleteTransactions) {
      onDeleteTransactions(selectedIds);
      setSelectedIds([]);
    }
  };

  // Export full CSV format statement
  const triggerCSVExport = () => {
    const csv = stringifyCSV([
      ["Budget", "Date", "Type", "Amount", "Description", "Recurrence"],
      ...filtered.map((tx) => [
        tx.budget,
        tx.date,
        tx.type,
        tx.amount,
        tx.description,
        tx.recurrence,
      ]),
    ]);
    const blob = new Blob([csv], { type: "text/csv" });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.setAttribute("href", url);
    a.setAttribute(
      "download",
      `budget_statement_${selectedBudgetFilter || "all"}.csv`,
    );
    a.click();
    URL.revokeObjectURL(url);
  };

  if (mode === "dashboard") {
    // Mode 1: Dashboard Sidecard representation (Screenshot 1)
    return (
      <div
        id="recent-activity-dashboard"
        className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm flex flex-col justify-between"
      >
        <div>
          <div className="activity-heading">
            <h3 className="text-base font-bold text-slate-900 tracking-tight">
              Recent Activity
            </h3>
            {onViewAll && (
              <button
                className="text-xs font-semibold text-brand-700 hover:underline"
                onClick={onViewAll}
              >
                All transactions
              </button>
            )}
          </div>

          <div className="activity-list font-sans">
            {filtered.slice(0, 5).map((tx, idx) => {
              const isProfit = tx.type === "profit";
              const iconBg = isProfit
                ? "bg-brand-50 border-brand-200 text-brand-700"
                : "bg-red-50 border-red-200 text-red-700";
              const icon = isProfit ? (
                <ArrowUpRight className="w-5 h-5" />
              ) : (
                <ArrowDownLeft className="w-5 h-5" />
              );
              const statusText =
                tx.status === "scheduled" ? "Scheduled" : "Posted";
              const statusBg =
                tx.status === "scheduled"
                  ? "bg-amber-50 text-amber-700 border-amber-200"
                  : "bg-slate-50 text-slate-600 border-slate-200";

              return (
                <div key={tx.id || idx} className="activity-row">
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className={`activity-icon rounded-lg ${iconBg} shrink-0`}
                    >
                      {icon}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {tx.description || "Transaction"}
                      </p>
                      <p className="text-xs text-slate-600 font-sans mt-0.5">
                        {tx.budget} • {formatLedgerDate(tx.date, true)}
                      </p>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <p
                      className={`text-sm font-bold tracking-tight font-mono ${isProfit ? "text-emerald-700" : "text-red-700"}`}
                    >
                      {isProfit ? "+" : "-"}
                      {formatCurrency(tx.amount)}
                    </p>
                    <span
                      className={`inline-block px-1.5 py-0.5 rounded border text-xs font-bold mt-1 tracking-wider ${statusBg}`}
                    >
                      {statusText}
                    </span>
                  </div>
                </div>
              );
            })}

            {filtered.length === 0 && (
              <div className="activity-empty">
                <HistoryIcon />
                <p>No recent transactions yet.</p>
              </div>
            )}
          </div>
        </div>

        <button
          onClick={triggerCSVExport}
          id="btn-download-statement"
          className="w-full mt-3 py-2 px-4 bg-slate-100 border border-slate-300/60 hover:bg-slate-200 text-slate-700 hover:text-slate-900 text-sm font-semibold rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>Download Statement</span>
        </button>
      </div>
    );
  }

  // Mode 2: Budget Detail fully featured list (Screenshot 2)
  if (mode === "budget-view" && isImporting && onImportTransactions) {
    return (
      <ImportTransactions
        existingBudgets={existingBudgetNames || []}
        existingTransactions={transactions}
        existingAccounts={existingAccounts}
        onImportComplete={onImportTransactions}
        onCancel={() => setIsImporting(false)}
      />
    );
  }

  return (
    <div
      id="recent-activity-tabular"
      className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm"
    >
      {/* Table search & Actions Header bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4 mb-4">
        <h4 className="text-base font-bold text-slate-900 tracking-tight">
          Recent Activity
        </h4>

        <div className="flex flex-wrap items-center gap-2">
          {/* Detailed keyword finder input */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500" />
            <input
              type="text"
              placeholder="Search transactions..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 pr-4 py-2 w-full sm:w-56 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-500 focus:border-brand-500 outline-none transition-colors"
            />
          </div>

          <button
            type="button"
            onClick={() => setSearchQuery("")}
            className="p-2 text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors cursor-pointer"
            title="Clear Search Filters"
          >
            <Filter className="w-4 h-4" />
          </button>

          {selectedIds.length > 0 && onDeleteTransactions && (
            <button
              onClick={handleDeleteSelected}
              className="px-3 py-2 bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 text-xs font-bold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Erase Selected ({selectedIds.length})</span>
            </button>
          )}

          {onImportTransactions && (
            <button
              onClick={() => setIsImporting(true)}
              className="px-3 py-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-brand-700 hover:text-slate-900 text-xs font-bold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer hover:border-brand-500/30"
              title="Import local CSV or statement files"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import CSV/Excel</span>
            </button>
          )}

          <button
            onClick={triggerCSVExport}
            className="px-3 py-2 bg-brand-700 hover:bg-brand-600 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer shadow-sm shadow-brand-700/25"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* Structured Sheet Rows */}
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 text-slate-600 font-bold uppercase tracking-wider border-b border-slate-200">
              {onDeleteTransactions && (
                <th className="p-3 w-10">
                  <input
                    type="checkbox"
                    checked={
                      filtered.length > 0 &&
                      selectedIds.length === filtered.length
                    }
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedIds(filtered.map((t) => t.id));
                      } else {
                        setSelectedIds([]);
                      }
                    }}
                    className="rounded text-brand-700 bg-white border-slate-200 focus:ring-0 focus:ring-offset-0 w-3.5 h-3.5"
                  />
                </th>
              )}
              <th className="p-3">Date</th>
              <th className="p-3">Description</th>
              <th className="p-3">Type</th>
              <th className="p-3">Recurrence</th>
              <th className="p-3 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800 bg-white/60">
            {filtered.map((tx) => {
              const checked = selectedIds.includes(tx.id);
              const isProfit = tx.type === "profit";
              return (
                <tr
                  key={tx.id}
                  className={`hover:bg-slate-100/40 transition-all ${checked ? "bg-brand-50" : ""}`}
                >
                  {onDeleteTransactions && (
                    <td className="p-3">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(tx.id)}
                        className="rounded text-brand-700 bg-slate-50 border-slate-200 focus:ring-0 focus:ring-offset-0 w-3.5 h-3.5 cursor-pointer"
                      />
                    </td>
                  )}
                  <td className="p-3 font-mono text-slate-600">
                    {formatLedgerDate(tx.date)}
                  </td>
                  <td className="p-3 font-semibold text-slate-900">
                    <span className="block">
                      {tx.description}
                      {tx.status === "scheduled" && (
                        <span className="ml-2 text-amber-700 text-xs">
                          Scheduled
                        </span>
                      )}
                    </span>
                    <span className="text-xs text-slate-500 font-normal sm:hidden">
                      {tx.budget}
                    </span>
                  </td>
                  <td className="p-3">
                    <span
                      className={`px-2 py-0.5 rounded-md text-xs font-bold border ${
                        isProfit
                          ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/20"
                          : "bg-red-50 text-red-700 border-red-200"
                      }`}
                    >
                      {tx.type.toUpperCase()}
                    </span>
                  </td>
                  <td className="p-3 text-slate-600 capitalize">
                    {tx.recurrence}
                  </td>
                  <td
                    className={`p-3 text-right font-mono font-semibold ${isProfit ? "text-emerald-700" : "text-red-700"}`}
                  >
                    {isProfit ? "+" : "-"}
                    {formatCurrency(tx.amount)}
                  </td>
                </tr>
              );
            })}

            {filtered.length === 0 && (
              <tr>
                <td
                  colSpan={6}
                  className="p-8 text-center text-slate-600 font-sans italic bg-white"
                >
                  No matching transaction activity registered in the timeline.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-xs text-slate-500 font-sans mt-3 border-t border-slate-200 pt-3">
        <span>
          Showing {filtered.length} of{" "}
          {
            transactions.filter(
              (t) => !selectedBudgetFilter || t.budget === selectedBudgetFilter,
            ).length
          }{" "}
          total logs
        </span>
        <span>Cash Diet</span>
      </div>
    </div>
  );
}
