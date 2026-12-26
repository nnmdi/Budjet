import AccountAction, { readAccountLink } from "./components/AccountAction";
import { apiAvailable } from "./api";
import React, { useState, useEffect, useMemo } from "react";
import {
  Plus,
  RotateCcw,
  RotateCw,
  ArrowLeft,
  DollarSign,
  Wallet,
  TrendingUp,
  Compass,
  AlertCircle,
  Copy,
  Users,
  Wifi,
  TrendingDown,
  Radio,
  Activity,
  CheckCircle2,
  PiggyBank,
  ArrowUpRight,
  Sparkles,
  Tag,
  Info,
} from "lucide-react";
import { transactionClassifier } from "./utils/transactionClassifier";
import { Budget, Transaction, Collaborator } from "./types";
import { formatCurrency, generateScheduleDates } from "./utils";

// Component imports
import Sidebar from "./components/Sidebar";
import FinancialAccounts from "./components/FinancialAccounts";
import AssistantChat from "./components/AssistantChat";
import ActiveBudgets from "./components/ActiveBudgets";
import DashboardOverview from "./components/DashboardOverview";
import { monthlyCashflow, weeklyCashflow } from "./domain/cashflow";
import {
  applyStatementImport,
  importedSources,
  type ImportReport,
} from "./domain/statement-import";
import AnomalyAlerts from "./components/AnomalyAlerts";
import { useSpendingPreferences } from "./hooks/useSpendingPreferences";
import { spendingStatus } from "./domain/overspending";
import OverspendingAlerts from "./components/OverspendingAlerts";
import ProjectionInsights from "./components/ProjectionInsights";
import RecentActivity from "./components/RecentActivity";
import DueToday, { RecurringBill } from "./components/DueToday";
import SmartProjections from "./components/SmartProjections";
import Calculator from "./components/Calculator";
import CollaborationHub from "./components/CollaborationHub";
import Toast, { ToastItem } from "./components/Toast";
import AuthOverlay from "./components/AuthOverlay";

import useWorkspace, { request } from "./hooks/useWorkspace";
import {
  addTransactions,
  createBudget,
  deleteTransactions,
  normalizeLedger,
  removeBudget,
  renameBudget,
  resetBalance,
  setBudgetMode,
  settleBill,
  todayIn,
  cents,
} from "./domain/ledger";
const makeId = () => crypto.randomUUID();
export default function App() {
  const [accountAction, setAccountAction] = useState(readAccountLink);
  const [userEmail, setUserEmail] = useState("");
  const [userName, setUserName] = useState("");
  const [authReady, setAuthReady] = useState(!apiAvailable);
  const [isGuestMode, setIsGuestMode] = useState(false);
  const [currentTab, setCurrentTab] = useState("dashboard");
  const [openSpendingSettings, setOpenSpendingSettings] = useState(false);
  useEffect(() => {
    // The request is only for the initial mount after leaving Overview.
    if (currentTab !== "dashboard" && openSpendingSettings)
      setOpenSpendingSettings(false);
  }, [currentTab, openSpendingSettings]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [activeBudgetFilter, setActiveBudgetFilter] = useState<string | null>(
    null,
  );
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [roomInvitation, setRoomInvitation] = useState("");
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const triggerToast = (
    message: string,
    type: "success" | "info" | "warning" = "success",
  ) => {
    const toast = { id: makeId(), message, type };
    setToasts((prev) => [...prev, toast]);
    setTimeout(() => dismissToast(toast.id), 6000);
  };
  const dismissToast = (id: string) =>
    setToasts((prev) => prev.filter((t) => t.id !== id));
  const workspace = useWorkspace(userEmail, isGuestMode, (message) =>
    triggerToast(message, "warning"),
  );
  const { budgets, transactions, bills: dueBills } = workspace.ledger;
  const roomId = workspace.roomId;
  const statementSources = useMemo(
    () => importedSources(transactions),
    [transactions],
  );
  const spendingScope = JSON.stringify([
    userEmail || "guest",
    roomId || "personal",
  ]);
  const { prefs: spendingPrefs } = useSpendingPreferences(spendingScope);
  const paidBills: string[] = [];
  const activeUsers: Collaborator[] = [];
  const roomDetails = roomId
    ? { id: roomId, history: [], version: 1, budgets, transactions }
    : null;
  const [online, setOnline] = useState(navigator.onLine);
  const undoStack = workspace.canUndo ? [1] : [],
    redoStack = workspace.canRedo ? [1] : [];
  const executeUndo = () => void workspace.undo(),
    executeRedo = () => void workspace.redo();
  const [txAmount, setTxAmount] = useState("");
  const [txAccount, setTxAccount] = useState("");
  const [txType, setTxType] = useState<"profit" | "expense">("expense");
  const [txRecurrence, setTxRecurrence] = useState("one-time"),
    [txCustomWeeks, setTxCustomWeeks] = useState("3"),
    [txOccurrencesCount, setTxOccurrencesCount] = useState("12"),
    [txDescription, setTxDescription] = useState("");
  const [isEditingGoal, setIsEditingGoal] = useState(false),
    [goalInputValue, setGoalInputValue] = useState("");
  const txClassification = useMemo(
    () => transactionClassifier.classify(txDescription),
    [txDescription],
  );
  const [showQuickCreate, setShowQuickCreate] = useState(false),
    [newNameInput, setNewNameInput] = useState(""),
    [newBalanceInput, setNewBalanceInput] = useState("");
  const [showQuickRename, setShowQuickRename] = useState(false),
    [oldRenameSelect, setOldRenameSelect] = useState(""),
    [newNameSelect, setNewNameSelect] = useState("");
  const [budgetToDelete, setBudgetToDelete] = useState<string | null>(null),
    [budgetToReset, setBudgetToReset] = useState<string | null>(null),
    [resetBalanceAmountInput, setResetBalanceAmountInput] = useState("");
  useEffect(() => {
    // Old client-side passwords are not credentials for server accounts.
    try {
      localStorage.removeItem("budgetmanager_accounts");
      localStorage.removeItem("budjet_dynamic_ml_data");
    } catch {}
    if (apiAvailable && !accountAction)
      request("/api/auth/me")
        .then((data) => {
          setUserEmail(data.user.email);
          setUserName(data.user.name);
        })
        .catch(() => {})
        .finally(() => setAuthReady(true));
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  useEffect(() => {
    if (activeBudgetFilter && !Object.hasOwn(budgets, activeBudgetFilter))
      setActiveBudgetFilter(null);
  }, [budgets, activeBudgetFilter]);
  const handleLogin = (email: string, name: string) => {
    setUserEmail(email);
    setUserName(name);
    setIsGuestMode(false);
    setActiveBudgetFilter(null);
  };
  const handleLogout = async () => {
    if (workspace.busy) {
      triggerToast("Wait for the current save before signing out.", "info");
      return;
    }
    try {
      if (apiAvailable && userEmail)
        await request("/api/auth/logout", { method: "POST" });
      setUserEmail("");
      setUserName("");
      setIsGuestMode(false);
      setActiveBudgetFilter(null);
      setCurrentTab("dashboard");
    } catch (e) {
      triggerToast((e as Error).message, "warning");
    }
  };
  const handleCreateRoom = async () => {
    try {
      const data = await workspace.createRoom();
      if (!data) return;
      setShowJoinModal(true);
      setRoomInvitation(data.invitation);
      triggerToast("Private shared room created.");
    } catch (e) {
      triggerToast((e as Error).message, "warning");
    }
  };
  const handleJoinRoom = async (invitation: string) => {
    try {
      const [id, token] = invitation.trim().split(".");
      await workspace.switchRoom(id, token);
      setShowJoinModal(false);
      setActiveBudgetFilter(null);
    } catch (e) {
      triggerToast((e as Error).message, "warning");
    }
  };
  const handleDisconnectRoom = () => {
    setRoomInvitation("");
    void workspace
      .switchRoom(null)
      .catch((e) => triggerToast(e.message, "warning"));
    setActiveBudgetFilter(null);
  };
  const handleAddNewTransaction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBudgetFilter) return;
    const amount = Number(txAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      triggerToast("Enter a positive amount.", "warning");
      return;
    }
    const day = todayIn(workspace.ledger.timeZone);
    const freq =
      txRecurrence === "weekly"
        ? "w"
        : txRecurrence === "bi-weekly"
          ? "b"
          : txRecurrence === "yearly"
            ? "y"
            : txRecurrence === "custom-weeks"
              ? "c"
              : "m";
    let dates: string[];
    try {
      dates =
        txRecurrence === "one-time"
          ? [day]
          : generateScheduleDates(
              day,
              freq,
              txRecurrence === "custom-weeks" ? "weeks" : undefined,
              Math.max(1, Number(txCustomWeeks) || 1),
              Math.max(1, Math.min(100, Number(txOccurrencesCount) || 12)),
            );
    } catch (error) {
      triggerToast((error as Error).message, "warning");
      return;
    }
    const items: Transaction[] = dates.map((date) => ({
      id: makeId(),
      budget: activeBudgetFilter,
      date: date.slice(0, 10),
      type: txType,
      amount,
      description:
        txDescription.trim() || `Transaction on ${activeBudgetFilter}`,
      recurrence: txRecurrence,
      ...(workspace.ledger.accounts?.some((a) => a.id === txAccount)
        ? { accountId: txAccount }
        : {}),
    }));
    void workspace.edit((current) => addTransactions(current, items));
    setTxAmount("");
    setTxDescription("");
    setTxAccount("");
    setTxRecurrence("one-time");
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (
        !(e.ctrlKey || e.metaKey) ||
        target?.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName)
      )
        return;
      if (e.key.toLowerCase() === "z") {
        e.preventDefault();
        void (e.shiftKey ? workspace.redo() : workspace.undo());
      } else if (e.key.toLowerCase() === "y") {
        e.preventDefault();
        void workspace.redo();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [userEmail, isGuestMode, roomId]);
  const handlePayBill = (bill: RecurringBill) =>
    void workspace.edit((current) =>
      settleBill(
        current,
        bill.id,
        activeBudgetFilter || undefined,
        bill.dueDate,
      ),
    );
  const handleCreateBill = (bill: RecurringBill) =>
    void workspace.edit((current) =>
      normalizeLedger({ ...current, bills: [...current.bills, bill] }),
    );
  const handleDeleteBill = (id: string) =>
    void workspace.edit((current) => ({
      ...current,
      bills: current.bills.filter((b) => b.id !== id),
    }));
  const handleDeleteTransactionsBatch = (ids: string[]) =>
    void workspace.edit((current) => deleteTransactions(current, ids));
  const handleImportTransactionsBatch = (
    items: Transaction[],
    report: ImportReport,
  ) =>
    workspace.edit((current) => applyStatementImport(current, items, report));
  const handleCreateNewBudget = () => {
    const value = newBalanceInput.trim() ? Number(newBalanceInput) : 0;
    void workspace.edit((current) =>
      createBudget(current, newNameInput, value),
    );
    setShowQuickCreate(false);
    setNewNameInput("");
    setNewBalanceInput("");
  };
  const handleRenameBudget = () => {
    void workspace.edit((current) =>
      renameBudget(current, oldRenameSelect, newNameSelect),
    );
    setShowQuickRename(false);
    setActiveBudgetFilter(null);
    setNewNameSelect("");
  };
  const handleResetBalance = (name: string) => {
    setBudgetToReset(name);
    setResetBalanceAmountInput(String(budgets[name].balance));
  };
  const performResetBalance = (name: string, value: number) => {
    void workspace.edit((current) => resetBalance(current, name, value));
    setBudgetToReset(null);
  };
  const handleSetBudgetGoal = (name: string, goal: number | undefined) =>
    void workspace.edit((current) => ({
      ...current,
      budgets: {
        ...current.budgets,
        [name]: {
          ...current.budgets[name],
          targetBalance: goal,
          ...(goal !== undefined && current.budgets[name]?.mode === "tracking"
            ? { mode: "funded" as const }
            : {}),
        },
      },
    }));
  const handleDeleteBudgetDirect = (name: string) => setBudgetToDelete(name);
  const performDeleteBudget = (name: string) => {
    void workspace.edit((current) => removeBudget(current, name));
    setBudgetToDelete(null);
    setActiveBudgetFilter(null);
  };
  const exportBackup = () => {
    const blob = new Blob([JSON.stringify(workspace.ledger, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "cash-diet-backup.json";
    a.click();
    URL.revokeObjectURL(url);
  };
  const importBackup = async (file: File) => {
    try {
      if (file.size > 10_000_000) throw new Error("Backup is too large.");
      const parsed = normalizeLedger(JSON.parse(await file.text()));
      if (
        window.confirm(
          "Replace this workspace with this backup? Export a backup first to keep the current records.",
        )
      )
        void workspace.edit(() => parsed);
    } catch (e) {
      triggerToast((e as Error).message, "warning");
    }
  };
  // --- COMPUTE LIQUIDITY STATS ---
  const totalLiquidity = useMemo(() => {
    return (
      (Object.values(budgets) as Budget[]).reduce(
        (sum, b) => sum + cents(b.balance),
        0,
      ) / 100
    );
  }, [budgets]);

  // The chart and headline values share the same timezone-aware posted totals.
  const [dashboardNow, setDashboardNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setDashboardNow(new Date()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const dashboardDay = todayIn(workspace.ledger.timeZone, dashboardNow);
  const cashflow = useMemo(
    () =>
      monthlyCashflow(transactions, workspace.ledger.timeZone, dashboardNow),
    [transactions, workspace.ledger.timeZone, dashboardDay],
  );

  const weekly = useMemo(
    () => weeklyCashflow(transactions, workspace.ledger.timeZone, dashboardNow),
    [transactions, workspace.ledger.timeZone, dashboardDay],
  );
  const spendingStates = useMemo(
    () => spendingStatus(workspace.ledger, spendingPrefs.rules, dashboardNow),
    [workspace.ledger, spendingPrefs.rules, dashboardDay],
  );

  // --- DYNAMIC ADVISOR TIPS BASED ON REGISTERED BUDGETS ---
  const advisorTip = useMemo(() => {
    const budgetList = Object.values(budgets) as Budget[];

    // Case 1: No budgets
    if (budgetList.length === 0) {
      return {
        text: <>Create a budget to start tracking your funds and spending.</>,
        actionLabel: "Create First Budget",
        onClick: () => setShowQuickCreate(true),
      };
    }

    // Case 2: Only 1 budget
    if (budgetList.length === 1) {
      const single = budgetList[0];
      return {
        text: (
          <>
            You have registered <strong>{single.name}</strong> with a balance of{" "}
            <strong>{formatCurrency(single.balance)}</strong>. Consider creating
            a separate <strong>Emergency Buffer</strong> for unexpected
            expenses.
          </>
        ),
        actionLabel: "Register Emergency Buffer",
        onClick: () => {
          setNewNameInput("Emergency Goal");
          setNewBalanceInput("");
          setShowQuickCreate(true);
        },
      };
    }

    // Case 3: Has budget(s) running thin (< $100 or negative)
    const thinBudget = budgetList.find(
      (b) => b.mode !== "tracking" && b.balance < 100,
    );
    if (thinBudget) {
      return {
        text: (
          <>
            Your budget <strong>{thinBudget.name}</strong> has a balance of{" "}
            <strong>{formatCurrency(thinBudget.balance)}</strong>. Review its
            planned expenses and minimum reserve.
          </>
        ),
        actionLabel: `Manage ${thinBudget.name}`,
        onClick: () => {
          setActiveBudgetFilter(thinBudget.name);
          setCurrentTab("budgets");
        },
      };
    }

    // Case 4: General cashflow calculations from transactions
    const totalExpenses = transactions
      .filter((t) => t.type === "expense")
      .reduce((acc, curr) => acc + curr.amount, 0);
    const totalProfits = transactions
      .filter((t) => t.type === "profit")
      .reduce((acc, curr) => acc + curr.amount, 0);

    if (totalExpenses > totalProfits && transactions.length > 0) {
      return {
        text: (
          <>
            Aggregate cashflow metrics indicate total expense activity (
            <strong>{formatCurrency(totalExpenses)}</strong>) is outpacing
            registered income (<strong>{formatCurrency(totalProfits)}</strong>).
            Verify transaction categories to scale back on non-essential
            spending.
          </>
        ),
        actionLabel: "Optimize Cashflows",
        onClick: () => {
          setCurrentTab("calculator");
        },
      };
    }

    // Case 5: Standard high-liquidity general advisory
    const topBudget = [...budgetList].sort((a, b) => b.balance - a.balance)[0];
    return {
      text: (
        <>
          Your largest budget, <strong>{topBudget.name}</strong>, holds{" "}
          <strong>{formatCurrency(topBudget.balance)}</strong> in{" "}
          {topBudget.mode === "tracking"
            ? "recorded net activity. Review the account and spending categories."
            : "available funds. Review its balance and savings goal."}
        </>
      ),
      actionLabel: `Focus on ${topBudget.name}`,
      onClick: () => {
        setActiveBudgetFilter(topBudget.name);
        setCurrentTab("budgets");
      },
    };
  }, [budgets, transactions]);

  if (accountAction)
    return (
      <AccountAction
        action={accountAction}
        onDone={() => {
          setAccountAction(null);
          setUserEmail("");
          setUserName("");
          setIsGuestMode(false);
          setAuthReady(true);
        }}
      />
    );
  if (!authReady)
    return (
      <div className="p-8 text-slate-900 bg-slate-50 min-h-screen">
        Checking account session…
      </div>
    );
  if ((userEmail || isGuestMode) && !workspace.ready)
    return (
      <div className="p-8 text-slate-900 bg-slate-50 min-h-screen space-y-4">
        <p>Loading ledger…</p>
        <button onClick={() => location.reload()}>Retry</button>
        <button onClick={handleLogout}>Sign out</button>
        {!apiAvailable && (
          <label className="block">
            Recover from a JSON backup
            <input
              type="file"
              accept=".json"
              onChange={async (e) => {
                try {
                  const f = e.target.files?.[0];
                  if (f && f.size <= 10_000_000)
                    workspace.recover(JSON.parse(await f.text()));
                } catch (error) {
                  triggerToast((error as Error).message, "warning");
                }
              }}
            />
          </label>
        )}
        <Toast toasts={toasts} onDismiss={dismissToast} />
      </div>
    );
  // --- Auth Wall Gate ---
  if (!userEmail && !isGuestMode) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <AuthOverlay
          onLogin={handleLogin}
          onGuest={() => {
            setIsGuestMode(true);

            triggerToast(
              "Guest Mode enabled. Progress will not be saved.",
              "warning",
            );
          }}
        />
        <Toast toasts={toasts} onDismiss={dismissToast} />
      </div>
    );
  }

  // Render proper sub views
  return (
    <div
      id="application-container"
      data-sidebar-collapsed={sidebarCollapsed}
      className="min-h-screen text-slate-900 font-sans antialiased"
    >
      {/* Sidebar navigation */}
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapsed={() => setSidebarCollapsed((v) => !v)}
        currentTab={currentTab}
        onChangeTab={(tab) => {
          setCurrentTab(tab);
          setActiveBudgetFilter(null); // Reset detail filter when changing section
        }}
        online={online}
        roomId={roomId}
        activeUsers={activeUsers}
        onTriggerNewScenario={() => {
          setCurrentTab("calculator");
          setActiveBudgetFilter(null);
        }}
        userEmail={userEmail || "Guest session"}
        userName={userName || "Guest User"}
        onLogout={handleLogout}
        onShowJoinModal={() => setShowJoinModal(true)}
        onDisconnectRoom={handleDisconnectRoom}
        onShowToast={triggerToast}
      />

      {/* Main Screen Container content area */}
      <main
        id="app-main"
        className="min-w-0 px-4 pt-6 pb-16 sm:px-6 lg:px-8 xl:px-10"
      >
        <div className="workspace-utilities flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600">
          <span className="workspace-status">
            <span
              className={`workspace-status-dot ${workspace.busy || (apiAvailable && !online) ? "workspace-status-pending" : ""}`}
              aria-hidden="true"
            />
            {apiAvailable
              ? "Server account"
              : "Local profile: this browser only"}{" "}
            ·{" "}
            {workspace.busy
              ? "Saving…"
              : apiAvailable && !online
                ? "Offline"
                : "Ledger ready"}
          </span>
          <button onClick={exportBackup}>Export backup</button>
          <label className="cursor-pointer">
            Restore backup
            <input
              className="sr-only"
              type="file"
              accept=".json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void importBackup(f);
                e.target.value = "";
              }}
            />
          </label>
          {apiAvailable && userEmail && (
            <button
              onClick={() =>
                void workspace
                  .reload()
                  .catch((e) => triggerToast(e.message, "warning"))
              }
            >
              Reload latest
            </button>
          )}
        </div>
        {/* Guest Warning Banner */}
        {!userEmail && isGuestMode && (
          <div className="mb-6 p-4 bg-amber-500/10 border border-amber-500/20 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-900 animate-fadeIn">
            <div className="flex items-center gap-2.5">
              <div className="p-2 bg-amber-500/15 rounded-xl text-amber-700 shrink-0">
                <AlertCircle className="w-5 h-5 animate-pulse" />
              </div>
              <div>
                <p className="font-extrabold text-[13px] text-slate-900 leading-tight">
                  Guest Workspace / Transient Session
                </p>
                <p className="text-xs text-slate-900 mt-1 leading-relaxed">
                  Your transactions and budgets are NOT being saved. Create an
                  account or log in to persist your personal ledger across
                  sessions.
                </p>
              </div>
            </div>
            <button
              onClick={() => {
                setIsGuestMode(false);
              }}
              className="px-4 py-2 bg-brand-700 hover:bg-brand-600 text-white font-bold rounded-xl transition duration-150 shadow-md shadow-brand-700/10 hover:shadow-brand-600/20 text-xs shrink-0 cursor-pointer"
            >
              🔐 Create Account / Login
            </button>
          </div>
        )}

        {/* Dynamic Nav Header Bar */}
        <header
          id="tab-nav-header"
          className="flex items-center justify-between gap-4 flex-wrap xl:flex-nowrap mb-8 border-b border-slate-200/80 pb-5"
        >
          <div className="flex items-center gap-4 min-w-0">
            {activeBudgetFilter ? (
              <button
                onClick={() => setActiveBudgetFilter(null)}
                className="p-1.5 hover:bg-slate-100 rounded border border-slate-200 text-slate-600 hover:text-slate-900 transition-all cursor-pointer"
                title="Return to dashboard"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : null}
            <h2
              id="view-title"
              className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 capitalize break-words"
            >
              {activeBudgetFilter
                ? `Budget / ${activeBudgetFilter}`
                : currentTab === "dashboard"
                  ? "Overview"
                  : currentTab === "projections"
                    ? "Forecasts"
                    : currentTab === "assistant"
                      ? "AI Assistant"
                      : currentTab}
            </h2>
          </div>

          {/* Desktop utility controls and ADD TRANSACTION BUTTON */}
          <div
            id="header-actions"
            className="flex items-center gap-2 sm:gap-4 flex-wrap"
          >
            {/* Undo / Redo triggers */}
            <div className="flex items-center border border-slate-200 bg-white rounded-lg p-1 gap-1">
              <button
                onClick={executeUndo}
                disabled={undoStack.length === 0}
                className={`p-1.5 rounded hover:bg-slate-100 transition-colors cursor-pointer ${undoStack.length === 0 ? "opacity-30 cursor-not-allowed text-slate-500" : "text-brand-700"}`}
                title="Undo last action"
              >
                <RotateCcw className="w-4.5 h-4.5" />
              </button>
              <button
                onClick={executeRedo}
                disabled={redoStack.length === 0}
                className={`p-1.5 rounded hover:bg-slate-100 transition-colors cursor-pointer ${redoStack.length === 0 ? "opacity-30 cursor-not-allowed text-slate-500" : "text-brand-700"}`}
                title="Redo action"
              >
                <RotateCw className="w-4.5 h-4.5" />
              </button>
            </div>

            {/* General quick actions click list */}
            {!activeBudgetFilter && (
              <button
                onClick={() => {
                  const bList = Object.keys(budgets);
                  if (bList.length === 0) {
                    setShowQuickCreate(true);
                    return;
                  }
                  setCurrentTab("budgets");
                  setActiveBudgetFilter(bList[0]);
                }}
                id="btn-header-add-transaction"
                className="py-2.5 px-4 bg-brand-700 hover:bg-brand-650 text-white rounded-lg transition-all cursor-pointer"
              >
                <Plus
                  className="inline-block w-4 h-4 mr-1.5"
                  aria-hidden="true"
                />{" "}
                Add Transaction
              </button>
            )}
          </div>
        </header>

        {currentTab === "budgets" && (
          <OverspendingAlerts
            key={spendingScope}
            scope={spendingScope}
            ledger={workspace.ledger}
            defaultSettingsOpen={openSpendingSettings}
            onReview={(name) => {
              setCurrentTab("budgets");
              setActiveBudgetFilter(name);
            }}
          />
        )}
        {/* Session-scoped assistant stays mounted between tabs. A change of
            account or workspace discards the entire private conversation. */}
        <div
          className={currentTab === "assistant" ? "bento-workspace" : "hidden"}
          hidden={currentTab !== "assistant"}
        >
          <AssistantChat
            key={JSON.stringify([userEmail, roomId])}
            enabled={apiAvailable && Boolean(userEmail)}
            shared={Boolean(roomId)}
            visible={currentTab === "assistant"}
          />
        </div>
        {/* --- ROUTED WORKSPACE VIEWS --- */}
        <div
          className="bento-workspace"
          key={`${currentTab}-${activeBudgetFilter ?? "all"}`}
        >
          {currentTab === "assistant" ? null : currentTab === "calculator" ? (
            <Calculator budgets={budgets} />
          ) : currentTab === "accounts" ? (
            <FinancialAccounts
              key={spendingScope}
              ledger={workspace.ledger}
              edit={workspace.edit}
              busy={workspace.busy}
            />
          ) : currentTab === "budgets" && !activeBudgetFilter ? (
            // Tab 2: Budgets overview grid representation
            <div className="space-y-6 max-w-7xl mx-auto">
              <ActiveBudgets
                spendingStates={spendingStates}
                budgets={budgets}
                transactions={transactions}
                onManageBudget={(name) => {
                  setActiveBudgetFilter(name);
                }}
                onCreateBudget={() => setShowQuickCreate(true)}
                onRenameBudget={() => {
                  setOldRenameSelect(Object.keys(budgets)[0] || "");
                  setShowQuickRename(true);
                }}
              />
            </div>
          ) : currentTab === "transactions" && !activeBudgetFilter ? (
            // Tab 3: Transactions complete dataset spreadsheet listing
            <div className="max-w-7xl mx-auto">
              <RecentActivity
                key={spendingScope}
                transactions={transactions}
                mode="budget-view"
                onDeleteTransactions={handleDeleteTransactionsBatch}
                onImportTransactions={handleImportTransactionsBatch}
                existingBudgetNames={Object.keys(budgets)}
                existingAccounts={workspace.ledger.accounts?.map(
                  (a) => a.nickname,
                )}
              />
            </div>
          ) : currentTab === "projections" ? (
            // Tab: Smart Projections & Asset Forecasts
            <SmartProjections ledger={workspace.ledger} />
          ) : currentTab === "settings" ? (
            <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-2xl space-y-4 text-slate-700">
              <h3 className="text-lg font-bold text-slate-900">
                Workspace settings
              </h3>
              <p className="text-sm">
                Calendar timezone: {workspace.ledger.timeZone}. Scheduled
                entries become posted on their due date in this timezone.
              </p>
              <p className="text-sm">
                {apiAvailable
                  ? "Changes save after the server accepts them. If another editor changes this workspace first, reload the latest revision before retrying."
                  : "Changes save as one snapshot in this browser. Local profiles do not restrict access. Keep exported backups somewhere private."}
              </p>
              <section
                className="border-t border-slate-200 pt-4 space-y-2"
                aria-label="Statement import sources"
              >
                <h4 className="font-semibold">Statement import sources</h4>
                {statementSources.length ? (
                  statementSources.map((source) => (
                    <div
                      key={source.account}
                      className="flex flex-wrap justify-between gap-2 text-sm"
                    >
                      <span>{source.account}</span>
                      <span>
                        {source.rows} saved records · {source.batches} imports
                      </span>
                    </div>
                  ))
                ) : (
                  <p className="text-sm">
                    No source-tagged statement records yet.
                  </p>
                )}
                <p className="text-xs text-slate-600">
                  Counts reflect records currently saved in this workspace, not
                  a permanent audit log. Older imports may not have a source
                  nickname.
                </p>
              </section>
              <button
                onClick={exportBackup}
                className="rounded-xl bg-brand-700 p-3 text-white"
              >
                Export full backup
              </button>
              <p className="text-xs">
                Use Restore backup above to replace this workspace. Undo and
                redo apply to changes from this session.
              </p>
            </div>
          ) : activeBudgetFilter ? (
            // Tab 5: Dynamic Specific Budget Detailed Desk (Screenshot 2)
            <div className="space-y-8 max-w-7xl mx-auto">
              {/* Dark balance detail card header */}
              <div
                id="budget-detail-card"
                className="bg-white rounded-lg p-6 text-slate-900 border border-slate-200 shadow-lg relative overflow-hidden flex flex-col md:flex-row items-center justify-between gap-6"
              >
                <div className="space-y-3 z-10 flex-1">
                  <span className="text-xs font-bold text-slate-600 uppercase tracking-widest font-sans">
                    {budgets[activeBudgetFilter]?.mode === "tracking"
                      ? "Recorded net activity"
                      : "Total Available Balance"}
                  </span>
                  <h1 className="text-3xl md:text-4xl font-extrabold font-mono tracking-tight text-slate-900 mt-1">
                    {formatCurrency(budgets[activeBudgetFilter]?.balance || 0)}
                  </h1>
                  {budgets[activeBudgetFilter]?.mode === "tracking" ? (
                    <button
                      className="text-sm text-brand-700 font-semibold underline"
                      onClick={() =>
                        void workspace.edit((l) =>
                          setBudgetMode(l, activeBudgetFilter, "funded"),
                        )
                      }
                    >
                      Treat as funded budget
                    </button>
                  ) : budgets[activeBudgetFilter]?.openingBalanceCents === 0 &&
                    budgets[activeBudgetFilter]?.targetBalance === undefined &&
                    !workspace.ledger.transfers?.some(
                      (t) =>
                        t.fromBudgetId === budgets[activeBudgetFilter]?.id ||
                        t.toBudgetId === budgets[activeBudgetFilter]?.id,
                    ) ? (
                    <button
                      className="text-sm text-brand-700 font-semibold underline"
                      onClick={() =>
                        void workspace.edit((l) =>
                          setBudgetMode(l, activeBudgetFilter, "tracking"),
                        )
                      }
                    >
                      Track spending without allocated funds
                    </button>
                  ) : null}
                  <div className="flex items-center gap-2 mt-2">
                    <span className="flex items-center gap-1 text-xs text-emerald-700 font-bold font-sans">
                      <TrendingUp className="w-3.5 h-3.5" />
                      <span>
                        {budgets[activeBudgetFilter]?.mode === "tracking"
                          ? "Tracking category · not a bank overdraft or funded balance"
                          : "Posted balance · scheduled entries are separate"}
                      </span>
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5 pt-3">
                    <button
                      onClick={() => handleResetBalance(activeBudgetFilter)}
                      className="py-2 px-4 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded text-xs text-slate-900 font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      Reset Balance
                    </button>
                    <button
                      onClick={() =>
                        handleDeleteBudgetDirect(activeBudgetFilter)
                      }
                      className="py-2 px-4 bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 text-xs font-semibold rounded flex items-center gap-1.5 cursor-pointer"
                    >
                      Delete Budget
                    </button>
                  </div>

                  {/* 'Budget Goal' progress tracker */}
                  <div className="border-t border-slate-200/80 pt-4 mt-4 space-y-3 max-w-lg">
                    {isEditingGoal ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const val = parseFloat(goalInputValue);
                          if (isNaN(val) || val <= 0) {
                            handleSetBudgetGoal(activeBudgetFilter, undefined);
                          } else {
                            handleSetBudgetGoal(activeBudgetFilter, val);
                          }
                          setIsEditingGoal(false);
                        }}
                        className="flex items-center gap-2"
                      >
                        <div className="relative">
                          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-600">
                            $
                          </span>
                          <input
                            type="number"
                            min="0.01"
                            step="any"
                            placeholder="e.g. 5000"
                            value={goalInputValue}
                            onChange={(e) => setGoalInputValue(e.target.value)}
                            className="w-32 pl-6 pr-2 py-1.5 bg-white border border-slate-300 rounded text-xs text-slate-900 font-mono outline-none focus:border-brand-500"
                            required
                            autoFocus
                          />
                        </div>
                        <button
                          type="submit"
                          className="px-3 py-1.5 bg-brand-700 hover:bg-brand-600 text-white text-xs font-bold rounded cursor-pointer transition-all"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsEditingGoal(false)}
                          className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-medium rounded cursor-pointer transition-all"
                        >
                          Cancel
                        </button>
                      </form>
                    ) : (
                      <div className="flex items-center justify-between w-full">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-600 uppercase tracking-widest font-sans">
                            Budget Goal:
                          </span>
                          <span className="text-sm font-bold font-mono text-slate-900">
                            {budgets[activeBudgetFilter]?.targetBalance !==
                              undefined &&
                            budgets[activeBudgetFilter]!.targetBalance! > 0
                              ? formatCurrency(
                                  budgets[activeBudgetFilter]!.targetBalance!,
                                )
                              : "No Goal Set"}
                          </span>
                          {budgets[activeBudgetFilter]?.targetBalance !==
                            undefined &&
                            budgets[activeBudgetFilter]!.targetBalance! > 0 && (
                              <span className="text-xs font-bold text-brand-700 font-sans ml-1">
                                (
                                {Math.round(
                                  Math.min(
                                    100,
                                    Math.max(
                                      0,
                                      ((budgets[activeBudgetFilter]?.balance ||
                                        0) /
                                        budgets[activeBudgetFilter]!
                                          .targetBalance!) *
                                        100,
                                    ),
                                  ),
                                )}
                                % reached)
                              </span>
                            )}
                        </div>
                        <div className="flex items-center gap-3">
                          <button
                            onClick={() => {
                              const currentTarget =
                                budgets[activeBudgetFilter]?.targetBalance;
                              setGoalInputValue(
                                currentTarget ? currentTarget.toString() : "",
                              );
                              setIsEditingGoal(true);
                            }}
                            className="text-xs font-bold text-brand-700 hover:text-brand-700 font-sans cursor-pointer hover:underline"
                          >
                            {budgets[activeBudgetFilter]?.targetBalance !==
                              undefined &&
                            budgets[activeBudgetFilter]!.targetBalance! > 0
                              ? "Edit Goal"
                              : "Set Goal"}
                          </button>
                          {budgets[activeBudgetFilter]?.targetBalance !==
                            undefined &&
                            budgets[activeBudgetFilter]!.targetBalance! > 0 && (
                              <button
                                onClick={() => {
                                  handleSetBudgetGoal(
                                    activeBudgetFilter,
                                    undefined,
                                  );
                                }}
                                className="text-xs text-slate-500 hover:text-brand-700 font-sans cursor-pointer hover:underline"
                              >
                                Remove
                              </button>
                            )}
                        </div>
                      </div>
                    )}

                    {budgets[activeBudgetFilter]?.targetBalance !== undefined &&
                      budgets[activeBudgetFilter]!.targetBalance! > 0 && (
                        <div className="space-y-1.5 pt-0.5">
                          <div className="relative w-full h-2.5 bg-white border border-slate-200 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-brand-700 to-brand-400 rounded-full transition-all duration-500"
                              style={{
                                width: `${Math.round(Math.min(100, Math.max(0, ((budgets[activeBudgetFilter]?.balance || 0) / budgets[activeBudgetFilter]!.targetBalance!) * 100)))}%`,
                              }}
                            />
                          </div>

                          <p className="text-xs text-slate-700 font-sans tracking-wide">
                            {Math.round(
                              Math.min(
                                100,
                                Math.max(
                                  0,
                                  ((budgets[activeBudgetFilter]?.balance || 0) /
                                    budgets[activeBudgetFilter]!
                                      .targetBalance!) *
                                    100,
                                ),
                              ),
                            ) >= 100 ? (
                              <span className="text-emerald-700 font-bold flex items-center gap-1">
                                ✨ Goal achieved! Fantastic savings and
                                tracking!
                              </span>
                            ) : (
                              <span>
                                Saved{" "}
                                <strong>
                                  {formatCurrency(
                                    budgets[activeBudgetFilter]?.balance || 0,
                                  )}
                                </strong>{" "}
                                of{" "}
                                <strong>
                                  {formatCurrency(
                                    budgets[activeBudgetFilter]!.targetBalance!,
                                  )}
                                </strong>{" "}
                                target. Only{" "}
                                <strong>
                                  {formatCurrency(
                                    Math.max(
                                      0,
                                      budgets[activeBudgetFilter]!
                                        .targetBalance! -
                                        (budgets[activeBudgetFilter]?.balance ||
                                          0),
                                    ),
                                  )}
                                </strong>{" "}
                                left!
                              </span>
                            )}
                          </p>
                        </div>
                      )}
                  </div>
                </div>

                {/* Due Today panel inside Detailed view */}
                <div className="w-full md:w-80 shrink-0 z-10">
                  <DueToday
                    onAssignBudget={(id, budget) =>
                      void workspace.edit((current) => ({
                        ...current,
                        bills: current.bills.map((b) =>
                          b.id === id ? { ...b, budget } : b,
                        ),
                      }))
                    }
                    budgetNames={Object.keys(budgets)}
                    bills={dueBills}
                    onPayBill={handlePayBill}
                    paidIds={paidBills}
                    onAddBill={handleCreateBill}
                    onDeleteBill={handleDeleteBill}
                  />
                </div>

                {/* Absolute background card deco shape */}
                <div className="absolute right-0 bottom-0 opacity-10 pointer-events-none transform translate-y-6 translate-x-6">
                  <PiggyBank className="w-64 h-64 text-sky-700" />
                </div>
              </div>

              {/* Split row content layout */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Add Transaction form card */}
                <div className="bg-white border border-slate-200 rounded-lg p-6 shadow-sm h-fit">
                  <h3 className="text-base font-black text-slate-900 tracking-tight mb-4">
                    New Transaction
                  </h3>

                  <form
                    onSubmit={handleAddNewTransaction}
                    className="space-y-4 text-xs"
                  >
                    {/* Amount Value */}
                    <div className="space-y-1">
                      <label className="font-bold text-slate-600 uppercase tracking-widest text-xs block">
                        Amount ($)
                      </label>
                      <input
                        type="number"
                        required
                        min={0.01}
                        step="any"
                        placeholder="0.00"
                        value={txAmount}
                        onChange={(e) => setTxAmount(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded text-sm text-slate-900 font-mono focus:border-brand-400 font-medium outline-none"
                      />
                    </div>

                    {!!workspace.ledger.accounts?.length && (
                      <label className="block text-sm font-medium">
                        Financial account (optional)
                        <select
                          value={
                            workspace.ledger.accounts.some(
                              (a) => a.id === txAccount,
                            )
                              ? txAccount
                              : ""
                          }
                          onChange={(e) => setTxAccount(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded mt-1"
                        >
                          <option value="">Unassigned</option>
                          {workspace.ledger.accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.nickname}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <div className="grid grid-cols-2 gap-4">
                      {/* Choose Transaction Type */}
                      <div className="space-y-1">
                        <label className="font-bold text-slate-600 uppercase tracking-widest text-xs block">
                          Type
                        </label>
                        <select
                          value={txType}
                          onChange={(e) =>
                            setTxType(e.target.value as "profit" | "expense")
                          }
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded font-medium text-slate-900 focus:border-brand-400 outline-none [&>option]:bg-slate-50 [&>option]:text-slate-900"
                        >
                          <option value="expense">Expense</option>
                          <option value="profit">Profit</option>
                        </select>
                      </div>

                      {/* Choose Recurrence */}
                      <div className="space-y-1">
                        <label className="font-bold text-slate-600 uppercase tracking-widest text-xs block">
                          Recurrence
                        </label>
                        <select
                          value={txRecurrence}
                          onChange={(e) => setTxRecurrence(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded font-medium text-slate-900 focus:border-brand-400 outline-none [&>option]:bg-slate-50 [&>option]:text-slate-900"
                        >
                          <option value="one-time">One-time</option>
                          <option value="weekly">Weekly</option>
                          <option value="bi-weekly">Bi-weekly</option>
                          <option value="monthly">Monthly</option>
                          <option value="yearly">Yearly</option>
                          <option value="custom-weeks">X Weeks Interval</option>
                        </select>
                      </div>
                    </div>

                    {/* Progressive Recurrence Parameters Dashboard */}
                    {txRecurrence !== "one-time" && (
                      <div className="grid grid-cols-2 gap-3 bg-slate-50 border border-slate-200 p-2.5 rounded-lg animate-fadeIn text-xs">
                        {txRecurrence === "custom-weeks" ? (
                          <div className="space-y-1">
                            <label className="font-bold text-slate-600 uppercase tracking-widest text-xs block">
                              Weeks (X)
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={52}
                              required
                              value={txCustomWeeks}
                              onChange={(e) => setTxCustomWeeks(e.target.value)}
                              className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded font-mono text-slate-900 text-xs outline-none focus:border-brand-400"
                              placeholder="e.g. 3"
                            />
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <label className="font-bold text-slate-600 uppercase tracking-widest text-xs block">
                              Frequency Rules
                            </label>
                            <div className="px-2 py-1.5 bg-white border border-slate-200 text-slate-700 rounded font-bold font-mono text-xs uppercase tracking-wider text-center">
                              {txRecurrence === "weekly"
                                ? "Every 1 Week"
                                : txRecurrence === "bi-weekly"
                                  ? "Every 2 Weeks"
                                  : txRecurrence === "monthly"
                                    ? "Every Month"
                                    : "Every Year"}
                            </div>
                          </div>
                        )}

                        <div className="space-y-1">
                          <label className="font-bold text-slate-600 uppercase tracking-widest text-xs block">
                            Occurrences
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={100}
                            required
                            value={txOccurrencesCount}
                            onChange={(e) =>
                              setTxOccurrencesCount(e.target.value)
                            }
                            className="w-full px-2 py-1.5 bg-slate-50 border border-slate-200 rounded font-mono text-slate-900 text-xs outline-none focus:border-brand-400"
                            placeholder="e.g. 12"
                          />
                        </div>
                      </div>
                    )}

                    {/* Description Box */}
                    <div className="space-y-1">
                      <label className="font-bold text-slate-600 uppercase tracking-widest text-xs block">
                        Description
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={40}
                        placeholder="e.g. Weekly Groceries, Apple Store..."
                        value={txDescription}
                        onChange={(e) => setTxDescription(e.target.value)}
                        className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded font-mono text-slate-900 focus:border-brand-400 outline-none"
                      />
                    </div>

                    {/* Dynamic Naive Bayes Classifier Feedback panel */}
                    {txDescription.trim().length >= 2 && (
                      <div
                        id="ai-categorization-panel"
                        className="bg-white/65 border border-slate-200/85 rounded-lg p-3 space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between text-slate-600 pb-1.5 border-b border-dashed border-slate-200">
                          <span className="font-bold uppercase tracking-wider text-xs flex items-center gap-1 text-indigo-700">
                            <Sparkles className="w-3 h-3 animate-pulse text-indigo-700" />{" "}
                            Automated Pipeline
                          </span>
                          <span className="font-mono bg-indigo-50 border border-indigo-200 text-indigo-700 px-1.5 py-0.5 rounded font-bold text-xs">
                            {Math.round(txClassification.confidence * 100)}%
                            Probability
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="text-slate-600 text-xs uppercase tracking-wider">
                              Classification
                            </p>
                            <p className="text-xs font-bold text-slate-800 flex items-center gap-1 mt-0.5">
                              <Tag className="w-3 h-3 text-indigo-700" />
                              <span>{txClassification.category}</span>
                            </p>
                          </div>

                          {/* Interactive dynamic relocation action */}
                          {activeBudgetFilter &&
                            activeBudgetFilter.toLowerCase().trim() !==
                              txClassification.category
                                .toLowerCase()
                                .trim() && (
                              <div className="text-right">
                                {budgets[txClassification.category] ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActiveBudgetFilter(
                                        txClassification.category,
                                      );
                                      triggerToast(
                                        `Switched workspace compartment to '${txClassification.category}'`,
                                        "info",
                                      );
                                    }}
                                    className="py-1 px-2.5 bg-indigo-50 hover:bg-indigo-50 text-indigo-700 font-bold border border-indigo-200 rounded transition-all cursor-pointer text-xs"
                                  >
                                    Switch Category &rarr;
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const fresh: Budget = {
                                        name: txClassification.category,
                                        balance: 0,
                                        created: new Date()
                                          .toISOString()
                                          .slice(0, 19)
                                          .replace("T", " "),
                                      };
                                      void workspace.edit((current) =>
                                        createBudget(
                                          current,
                                          txClassification.category,
                                          0,
                                        ),
                                      );
                                      setActiveBudgetFilter(
                                        txClassification.category,
                                      );
                                      triggerToast(
                                        `Auto-created category & switched workspace to '${txClassification.category}'`,
                                        "success",
                                      );
                                    }}
                                    className="py-1 px-2 bg-red-50 hover:bg-red-100 text-red-700 font-bold border border-red-200 rounded transition-all cursor-pointer text-xs"
                                  >
                                    Create &amp; Switch &rarr;
                                  </button>
                                )}
                              </div>
                            )}
                        </div>

                        {/* Probabilities micro-distribution */}
                        <div className="space-y-1 pt-1.5 border-t border-slate-200">
                          <p className="text-xs text-slate-600 uppercase font-black tracking-wiest">
                            Estimated Bayes Likelihood Space:
                          </p>
                          <div className="grid grid-cols-2 gap-x-2 gap-y-1 font-mono text-xs text-slate-700">
                            {txClassification.allProbabilities
                              .slice(0, 4)
                              .map((p, idx) => (
                                <div
                                  key={idx}
                                  className="flex justify-between items-center bg-slate-50 py-0.5 px-1.5 rounded border border-slate-200/60 font-sans"
                                >
                                  <span className="truncate max-w-[65px] font-medium">
                                    {p.category}
                                  </span>
                                  <span className="text-indigo-700 font-bold">
                                    {(p.probability * 100).toFixed(0)}%
                                  </span>
                                </div>
                              ))}
                          </div>
                        </div>
                      </div>
                    )}

                    <button
                      type="submit"
                      className="w-full py-3 bg-brand-700 hover:bg-brand-650 text-white text-xs font-bold uppercase tracking-wider rounded transition-colors text-center cursor-pointer mt-2 block shadow-sm"
                    >
                      Confirm Transaction
                    </button>
                  </form>
                </div>

                {/* Interactive filtered activity table sheet segment */}
                <div className="lg:col-span-2">
                  <RecentActivity
                    key={spendingScope}
                    transactions={transactions}
                    mode="budget-view"
                    selectedBudgetFilter={activeBudgetFilter}
                    onDeleteTransactions={handleDeleteTransactionsBatch}
                    onImportTransactions={handleImportTransactionsBatch}
                    existingBudgetNames={Object.keys(budgets)}
                    existingAccounts={workspace.ledger.accounts?.map(
                      (a) => a.nickname,
                    )}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="dashboard-layout">
              <DashboardOverview
                balance={totalLiquidity}
                budgetCount={Object.keys(budgets).length}
                cashflow={cashflow}
                weekly={weekly}
              />
              <div className="dashboard-columns">
                <div className="dashboard-main-column">
                  <ActiveBudgets
                    layout="overview"
                    spendingStates={spendingStates}
                    budgets={budgets}
                    transactions={transactions}
                    onManageBudget={(name) => {
                      setCurrentTab("budgets");
                      setActiveBudgetFilter(name);
                    }}
                    onCreateBudget={() => setShowQuickCreate(true)}
                    onRenameBudget={() => {
                      setOldRenameSelect(Object.keys(budgets)[0] || "");
                      setShowQuickRename(true);
                    }}
                    onViewAll={() => {
                      setCurrentTab("budgets");
                      setActiveBudgetFilter(null);
                    }}
                  />
                  <OverspendingAlerts
                    key={spendingScope}
                    scope={spendingScope}
                    ledger={workspace.ledger}
                    onOpenSettings={() => {
                      setOpenSpendingSettings(true);
                      setActiveBudgetFilter(null);
                      setCurrentTab("budgets");
                    }}
                    onReview={(name) => {
                      setCurrentTab("budgets");
                      setActiveBudgetFilter(name);
                    }}
                  />
                  <AnomalyAlerts
                    transactions={transactions}
                    timeZone={workspace.ledger.timeZone}
                  />
                </div>
                <aside
                  className="dashboard-side-column"
                  aria-label="Activity and planning"
                >
                  <RecentActivity
                    mode="dashboard"
                    onViewAll={() => setCurrentTab("transactions")}
                    transactions={transactions}
                  />
                  <ProjectionInsights
                    totalLiquidity={totalLiquidity}
                    onRunCalculator={() => setCurrentTab("calculator")}
                  />
                  {Object.keys(budgets).length > 0 && (
                    <div id="alert-advisor-tip" className="dashboard-advisor">
                      <div className="flex items-center gap-2">
                        <Users size={17} aria-hidden="true" />
                        <h5 className="font-semibold">Budget insight</h5>
                      </div>
                      <p className="text-sm text-slate-700 leading-relaxed">
                        {advisorTip.text}
                      </p>
                      <button
                        onClick={advisorTip.onClick}
                        className="text-sm font-semibold text-brand-700 hover:underline text-left"
                      >
                        {advisorTip.actionLabel} &rarr;
                      </button>
                    </div>
                  )}
                </aside>
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Quick Create Budget Modal Overlay */}
      {showQuickCreate && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white max-w-sm w-full p-6 rounded-xl border border-slate-200 shadow-2xl space-y-4 font-sans text-xs">
            <h4 className="font-bold text-base text-slate-900 leading-snug">
              Create a budget
            </h4>
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="font-bold text-slate-600">Budget Name</label>
                <input
                  type="text"
                  placeholder="e.g. Savings Bucket"
                  value={newNameInput}
                  onChange={(e) => setNewNameInput(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 text-slate-900 rounded text-xs outline-none focus:border-brand-400 transition-colors font-bold font-sans"
                />
              </div>
              <div className="space-y-1">
                <label className="font-bold text-slate-600">
                  Starting Balance ($)
                </label>
                <input
                  type="number"
                  placeholder="0.00"
                  value={newBalanceInput}
                  onChange={(e) => setNewBalanceInput(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 text-slate-900 rounded text-xs outline-none focus:border-brand-400 transition-colors"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                onClick={() => setShowQuickCreate(false)}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-100 border border-slate-200 text-slate-600 hover:text-slate-900 rounded font-bold cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleCreateNewBudget}
                className="px-5 py-2 bg-brand-700 hover:bg-brand-600 text-white rounded font-bold cursor-pointer transition-colors"
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Rename Budget Modal Overlay */}
      {showQuickRename && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white max-w-sm w-full p-6 rounded-xl border border-slate-200 shadow-2xl space-y-4 font-sans text-xs">
            <h4 className="font-bold text-base text-slate-900 leading-snug">
              Rename a budget
            </h4>
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="font-bold text-slate-600">
                  Select Budget
                </label>
                <select
                  value={oldRenameSelect}
                  onChange={(e) => setOldRenameSelect(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded text-xs text-slate-900 outline-none focus:border-brand-400 cursor-pointer font-sans"
                >
                  {Object.keys(budgets).map((name) => (
                    <option
                      key={name}
                      value={name}
                      className="bg-slate-50 text-slate-900"
                    >
                      {name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="font-bold text-slate-600">
                  New Target Name
                </label>
                <input
                  type="text"
                  placeholder="e.g. Swiss Alps Expedition"
                  value={newNameSelect}
                  onChange={(e) => setNewNameSelect(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 text-slate-900 rounded text-xs outline-none focus:border-brand-400 transition-colors"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                onClick={() => setShowQuickRename(false)}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-100 border border-slate-200 text-slate-600 hover:text-slate-900 rounded font-bold cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleRenameBudget}
                className="px-5 py-2 bg-brand-700 hover:bg-brand-600 text-white rounded font-bold cursor-pointer transition-colors"
              >
                Confirm Rename
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Collaboration Session Join and Peer modal config */}
      {showJoinModal && (
        <CollaborationHub
          invitation={roomInvitation}
          online={online}
          roomId={roomId}
          roomDetails={roomDetails}
          activeUsers={activeUsers}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onDisconnectRoom={handleDisconnectRoom}
          onClose={() => setShowJoinModal(false)}
        />
      )}

      {/* Custom Budget Elimination Modal overlay */}
      {budgetToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white max-w-sm w-full p-6 rounded-xl border border-slate-200 shadow-2xl space-y-4 font-sans text-xs">
            <h4 className="font-bold text-base text-slate-900 leading-snug">
              Delete budget?
            </h4>
            <div className="space-y-2">
              <p className="text-slate-700 font-sans">
                Are you sure you want to delete budget{" "}
                <strong className="text-red-700">'{budgetToDelete}'</strong> and
                all associated transaction history entries?
              </p>
              <p className="text-xs text-amber-700 font-bold bg-amber-500/10 border border-amber-500/20 rounded p-2.5 font-sans">
                ⚠ Note: This action is fully undoable using the system's live
                memory stack (Cmd/Ctrl + Z), but will clear active calculations
                immediately.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                onClick={() => setBudgetToDelete(null)}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-100 border border-slate-200 text-slate-600 hover:text-slate-900 rounded font-bold cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => performDeleteBudget(budgetToDelete)}
                className="px-5 py-2 bg-red-700 hover:bg-red-800 text-white rounded font-bold cursor-pointer transition-colors"
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom Balance adjustment / Reset Modal overlay */}
      {budgetToReset && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white max-w-sm w-full p-6 rounded-xl border border-slate-200 shadow-2xl space-y-4 font-sans text-xs">
            <h4 className="font-bold text-base text-slate-900 leading-snug">
              Reset Budget Balance
            </h4>
            <div className="space-y-3">
              <p className="text-slate-700 font-sans">
                Adjust ledger settings for starting capsule balance of{" "}
                <strong className="text-brand-700">'{budgetToReset}'</strong>.
              </p>
              <div className="space-y-1">
                <label className="font-bold text-slate-600">
                  New Target Balance ($)
                </label>
                <input
                  type="number"
                  step="any"
                  placeholder="0.00"
                  value={resetBalanceAmountInput}
                  onChange={(e) => setResetBalanceAmountInput(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 text-slate-900 rounded text-xs outline-none focus:border-brand-400 transition-colors font-bold font-sans"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                onClick={() => {
                  setBudgetToReset(null);
                  setResetBalanceAmountInput("");
                }}
                className="px-3 py-2 bg-slate-100 hover:bg-slate-100 border border-slate-200 text-slate-600 hover:text-slate-900 rounded font-bold cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={() => {
                  const val = parseFloat(resetBalanceAmountInput);
                  if (isNaN(val)) {
                    triggerToast(
                      "Please enter a valid balance amount.",
                      "warning",
                    );
                    return;
                  }
                  performResetBalance(budgetToReset, val);
                }}
                className="px-5 py-2 bg-brand-700 hover:bg-brand-600 text-white rounded font-bold cursor-pointer transition-colors"
              >
                Update Balance
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Floating System-wide action Alerts Toasts */}
      <Toast toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
