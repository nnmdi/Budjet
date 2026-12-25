import { useMemo } from "react";
import { ArrowUpRight, Wallet, Plus } from "lucide-react";
import SpendingMeter from "./SpendingMeter";
import { budgetKey, spendingStatus } from "../domain/overspending";
import { Budget, Transaction } from "../types";
import { formatCurrency, generateSparklinePoints } from "../utils";

interface ActiveBudgetsProps {
  budgets: Record<string, Budget>;
  transactions: Transaction[];
  onManageBudget: (name: string) => void;
  onCreateBudget?: () => void;
  onViewAll?: () => void;
  onRenameBudget?: () => void;
  spendingStates?: ReturnType<typeof spendingStatus>;
  layout?: "grid" | "overview";
}

export default function ActiveBudgets({
  budgets,
  transactions,
  onManageBudget,
  onCreateBudget,
  onViewAll,
  onRenameBudget,
  spendingStates = [],
  layout = "grid",
}: ActiveBudgetsProps) {
  const budgetList = Object.values(budgets);
  const spendingByBudget = new Map(spendingStates.map((s) => [s.key, s]));
  const postedByBudget = useMemo(() => {
    const grouped = new Map<string, Transaction[]>();
    for (const transaction of transactions) {
      if (transaction.status !== "posted") continue;
      const group = grouped.get(transaction.budget);
      if (group) group.push(transaction);
      else grouped.set(transaction.budget, [transaction]);
    }
    return grouped;
  }, [transactions]);
  return (
    <section
      id="active-budgets-section"
      aria-labelledby="active-budgets-heading"
      className={layout === "overview" ? "budget-overview-panel" : ""}
    >
      <div className="budgets-panel-header flex flex-wrap items-center justify-between gap-3 mb-4">
        <h3
          id="active-budgets-heading"
          className="text-lg font-bold tracking-tight"
        >
          Active Budgets{" "}
          <span className="ml-1 text-sm font-medium text-slate-600">
            ({budgetList.length})
          </span>
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          {onViewAll && budgetList.length > 0 && (
            <button
              onClick={onViewAll}
              className="text-sm font-semibold text-brand-700 hover:underline"
            >
              View All
            </button>
          )}
          {onRenameBudget && budgetList.length > 0 && (
            <button
              onClick={onRenameBudget}
              className="budget-secondary-action"
            >
              Rename Budget
            </button>
          )}
          {onCreateBudget && (
            <button
              onClick={onCreateBudget}
              className="budget-create-action px-3.5 py-2 text-sm font-semibold rounded-lg flex items-center gap-1.5"
            >
              <Plus size={16} aria-hidden="true" /> Create Budget
            </button>
          )}
        </div>
      </div>
      <div
        id="active-budgets-grid"
        className={
          layout === "overview"
            ? "budget-overview-list"
            : "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4"
        }
      >
        {budgetList.map((bg) => {
          const spending = spendingByBudget.get(budgetKey(bg));
          const posted = postedByBudget.get(bg.name) ?? [];
          const goal =
            bg.targetBalance && bg.targetBalance > 0
              ? bg.targetBalance
              : undefined;
          const progress = goal
            ? Math.round(Math.min(100, Math.max(0, (bg.balance / goal) * 100)))
            : 0;
          const status =
            bg.mode === "tracking"
              ? "Tracking category"
              : bg.balance < 0
                ? "Negative balance"
                : goal && bg.balance >= goal
                  ? "Goal reached"
                  : bg.balance === 0
                    ? "No funds"
                    : "Available";
          const statusColor =
            bg.mode === "tracking"
              ? "bg-slate-100 text-slate-600"
              : bg.balance < 0
                ? "bg-red-50 text-red-700"
                : bg.balance === 0
                  ? "bg-slate-100 text-slate-600"
                  : "bg-brand-50 text-brand-700";
          if (layout === "overview")
            return (
              <article
                key={bg.id || bg.name}
                id={`budget-card-${bg.name.replace(/\s+/g, "-")}`}
                className="budget-overview-row"
              >
                <div className="budget-row-identity">
                  <span className="budget-row-icon">
                    <Wallet size={19} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <h4 className="font-semibold break-words">{bg.name}</h4>
                    <p className="text-xs text-slate-600">
                      {posted.length} posted{" "}
                      {posted.length === 1 ? "transaction" : "transactions"}
                    </p>
                  </div>
                </div>
                <div className="budget-row-balance">
                  <p
                    className={`font-semibold font-mono text-lg tracking-tight break-words ${bg.mode !== "tracking" && bg.balance < 0 ? "text-red-700" : ""}`}
                  >
                    {formatCurrency(bg.balance)}
                  </p>
                  <p
                    className={`text-xs ${bg.mode !== "tracking" && bg.balance < 0 ? "text-red-700" : "text-slate-600"}`}
                  >
                    {status}
                  </p>
                  {goal && (
                    <div className="budget-row-goal">
                      <div
                        role="progressbar"
                        aria-label={`${bg.name} goal progress`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={progress}
                        className="budget-progress"
                      >
                        <span style={{ width: `${progress}%` }} />
                      </div>
                      <span className="text-xs text-slate-600">
                        Savings goal · {progress}% of {formatCurrency(goal)}
                      </span>
                    </div>
                  )}
                </div>
                <button
                  onClick={() => onManageBudget(bg.name)}
                  className="budget-row-manage"
                >
                  Manage <ArrowUpRight size={14} aria-hidden="true" />
                </button>
                {spending && spending.limit > 0 && (
                  <div className="budget-row-spending">
                    <SpendingMeter
                      name={bg.name}
                      spent={spending.spent}
                      limit={spending.limit}
                    />
                  </div>
                )}
              </article>
            );
          return (
            <article
              key={bg.id || bg.name}
              id={`budget-card-${bg.name.replace(/\s+/g, "-")}`}
              className="budget-card bg-white border border-slate-200 rounded-2xl flex flex-col justify-between gap-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h4 className="font-semibold text-slate-900 text-base break-words">
                    {bg.name}
                  </h4>
                  <p className="text-xs text-slate-600 mt-1">
                    {bg.mode === "tracking"
                      ? "Recorded net activity"
                      : "Available balance"}
                  </p>
                  <p
                    className={`text-2xl font-bold font-mono tracking-tight mt-1 break-words ${bg.mode !== "tracking" && bg.balance < 0 ? "text-red-700" : "text-slate-900"}`}
                  >
                    {formatCurrency(bg.balance)}
                  </p>
                </div>
                <div className="metric-icon bg-brand-50 text-brand-700">
                  <Wallet size={19} aria-hidden="true" />
                </div>
              </div>
              {posted.length >= 2 ? (
                <div>
                  <svg
                    role="img"
                    aria-label={`Posted transaction trend for ${bg.name}`}
                    className="w-full h-12"
                    viewBox="0 0 200 50"
                    preserveAspectRatio="none"
                  >
                    <path
                      d={generateSparklinePoints(posted, bg.name, 200, 50)}
                      fill="none"
                      stroke="#247147"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      vectorEffect="non-scaling-stroke"
                    />
                  </svg>
                  <p className="text-xs text-slate-500">
                    Posted transaction trend
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-500 py-2">
                  {posted.length === 0
                    ? "No posted transactions yet"
                    : "1 posted transaction"}
                </p>
              )}
              {goal && (
                <div className="space-y-2">
                  <div className="flex flex-wrap justify-between gap-1 text-xs text-slate-600">
                    <span>Goal: {formatCurrency(goal)}</span>
                    <span className="text-brand-700 font-semibold">
                      {progress}%
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label={`${bg.name} goal progress`}
                    aria-valuenow={progress}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="h-1.5 bg-slate-100 rounded-full overflow-hidden"
                  >
                    <div
                      className="h-full bg-brand-600 rounded-full"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                </div>
              )}
              {spending && spending.limit > 0 && (
                <SpendingMeter
                  name={bg.name}
                  spent={spending.spent}
                  limit={spending.limit}
                />
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
                <span
                  className={`px-2 py-1 rounded-md text-xs font-semibold ${statusColor}`}
                >
                  {status}
                </span>
                <button
                  onClick={() => onManageBudget(bg.name)}
                  className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline"
                >
                  Manage <ArrowUpRight size={15} aria-hidden="true" />
                </button>
              </div>
            </article>
          );
        })}
        {budgetList.length === 0 && (
          <div className="col-span-full border-2 border-dashed border-slate-200 rounded-2xl p-8 text-center text-slate-600 flex flex-col items-center justify-center gap-3">
            <div className="metric-icon bg-brand-50 text-brand-700">
              <Wallet size={20} aria-hidden="true" />
            </div>
            <p className="font-semibold text-slate-900">
              No active budgets created yet.
            </p>
            <p className="text-sm">
              Create a budget to track its balance, transactions and savings
              goal.
            </p>
            {onCreateBudget && (
              <button
                onClick={onCreateBudget}
                className="mt-1 py-2.5 px-4 bg-brand-700 hover:bg-brand-650 text-white text-sm font-semibold rounded-lg flex items-center gap-1.5"
              >
                <Plus size={16} aria-hidden="true" /> Create New Budget Now
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
