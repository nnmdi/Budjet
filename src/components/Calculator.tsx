import React, { useState, useMemo } from "react";
import {
  Plus,
  Trash2,
  TrendingUp,
  Sparkles,
  Layers,
  DollarSign,
  Lightbulb,
  Briefcase,
  Download,
} from "lucide-react";
import { Budget, HypotheticalEntry } from "../types";
import { formatCurrency, generateScheduleDates } from "../utils";
import { motion } from "motion/react";

interface CalculatorProps {
  budgets: Record<string, Budget>;
}

export default function Calculator({ budgets }: CalculatorProps) {
  const budgetList = Object.values(budgets);

  // States mirroring screenplay
  const [baseType, setBaseType] = useState<"existing" | "custom">("existing");
  const [selectedBudget, setSelectedBudget] = useState(
    budgetList[0]?.name || "",
  );
  const [customBalance, setCustomBalance] = useState("");

  // Fetch the active starting balance
  const startingBalance = useMemo(() => {
    if (baseType === "existing") {
      const b = budgets[selectedBudget];
      return b ? b.balance : 0;
    }
    const val = parseFloat(customBalance);
    return isNaN(val) ? 0 : val;
  }, [baseType, selectedBudget, customBalance, budgets]);

  // Temporary Sandbox entries
  const [entries, setEntries] = useState<HypotheticalEntry[]>([]);
  const [errorText, setErrorText] = useState("");

  // Form parameters
  const [formType, setFormType] = useState<"profit" | "expense">("expense");
  const [formAmount, setFormAmount] = useState("");
  const [formDesc, setFormDesc] = useState("");
  const [formFreq, setFormFreq] = useState<
    "o" | "d" | "w" | "b" | "m" | "y" | "c"
  >("o");
  const [customUnit, setCustomUnit] = useState<
    "days" | "weeks" | "months" | "years"
  >("months");
  const [customStep, setCustomStep] = useState("1");
  const [formCount, setFormCount] = useState("1");

  // Choose whether to enter start date or not
  const [provideDate, setProvideDate] = useState(false);
  const [formStartDate, setFormStartDate] = useState(
    new Date().toISOString().slice(0, 10),
  );

  // Export scenario function
  const handleExportCSV = () => {
    if (entries.length === 0) return;

    const headers = [
      "ID",
      "Type",
      "Description",
      "Amount ($)",
      "Frequency",
      "Start Date",
      "Occurrences",
      "Total Impact ($)",
      "Custom Timing Interval",
    ];
    const rows = entries.map((entry) => {
      const isProfit = entry.type === "profit";
      const totalImpact =
        entry.amount * (entry.frequency === "o" ? 1 : entry.count);

      let freqText = "";
      if (entry.frequency === "o") freqText = "Just once";
      else if (entry.frequency === "d") freqText = "Every day";
      else if (entry.frequency === "w") freqText = "Every week";
      else if (entry.frequency === "b") freqText = "Every two weeks";
      else if (entry.frequency === "m") freqText = "Every month";
      else if (entry.frequency === "y") freqText = "Every year";
      else if (entry.frequency === "c")
        freqText = `Custom (${entry.customStep} ${entry.customUnit})`;

      return [
        entry.id,
        entry.type === "profit" ? "Income" : "Expense",
        `"${entry.description.replace(/"/g, '""')}"`,
        isProfit ? entry.amount : -entry.amount,
        freqText,
        entry.startDate ? entry.startDate : "No Date",
        entry.frequency === "o" ? 1 : entry.count,
        isProfit ? totalImpact : -totalImpact,
        entry.frequency === "c"
          ? `${entry.customStep} ${entry.customUnit}`
          : "N/A",
      ];
    });

    const csvContent = [
      ["Cash Diet - What-If Scenario Plan Export"],
      [`Generated At: ${new Date().toLocaleString()}`],
      [`Starting Balance Base: ${startingBalance}`],
      [],
      headers,
      ...rows,
    ]
      .map((e) => e.join(","))
      .join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute(
      "download",
      `what_if_scenario_${new Date().toISOString().slice(0, 10)}.csv`,
    );
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Handle addition of entry
  const handleAddEntry = (e: React.FormEvent) => {
    e.preventDefault();
    const amountVal = parseFloat(formAmount);
    if (isNaN(amountVal) || amountVal <= 0) {
      setErrorText(
        "Please enter a valid positive number for transaction amount.",
      );
      return;
    }
    setErrorText("");

    const newEntry: HypotheticalEntry = {
      id: "hypo-" + Math.random().toString(36).substring(2, 9),
      type: formType,
      amount: amountVal,
      description: formDesc.trim() || `Hypothetical ${formType}`,
      frequency: formFreq,
      count: parseInt(formCount) || 1,
      startDate: provideDate ? formStartDate : "",
    };

    if (formFreq === "c") {
      newEntry.customUnit = customUnit;
      newEntry.customStep = parseInt(customStep) || 1;
    }

    setEntries([...entries, newEntry]);
    setFormAmount("");
    setFormDesc("");
    setFormFreq("o");
    setFormCount("1");
    // Preserve custom date but we can uncheck date toggle
    setProvideDate(false);
  };

  const handleDeleteEntry = (id: string) => {
    setEntries(entries.filter((entry) => entry.id !== id));
  };

  const handleClearScenario = () => {
    setEntries([]);
  };

  // Run dynamic cashflow expansion across 12-month horizon
  const scenarioStats = useMemo(() => {
    let projectedAdditions = 0;
    let projectedExpenses = 0;

    // Expand recurrence matrices for each entry to calculate totals
    entries.forEach((entry) => {
      // Find matches in 12-month calendar
      const scheduleDates = generateScheduleDates(
        entry.startDate || new Date().toISOString().slice(0, 10),
        entry.frequency,
        entry.customUnit,
        entry.customStep,
        entry.count,
      );

      const totalSum = entry.amount * scheduleDates.length;
      if (entry.type === "profit") {
        projectedAdditions += totalSum;
      } else {
        projectedExpenses += totalSum;
      }
    });

    const endingBalance =
      startingBalance + projectedAdditions - projectedExpenses;
    const changePercentage =
      startingBalance > 0
        ? ((endingBalance - startingBalance) / startingBalance) * 100
        : 0;

    return {
      projectedAdditions,
      projectedExpenses,
      endingBalance,
      changePercentage,
    };
  }, [startingBalance, entries]);

  // Compute points for drawing the beautiful, responsive projection area chart curves!
  const chartPointsData = useMemo(() => {
    // Generate cumulative monthly coordinates
    const months = [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec",
    ];
    const points: Array<{ name: string; val: number }> = [];

    // Distribute entries monthly
    let balance = startingBalance;
    points.push({ name: "Start", val: balance });

    // Expand all transaction dates to plot progressive monthly balance shifts
    const allOccurrences: Array<{
      date: Date;
      amount: number;
      type: "profit" | "expense";
    }> = [];

    entries.forEach((entry) => {
      const scheduleDates = generateScheduleDates(
        entry.startDate || new Date().toISOString().slice(0, 10),
        entry.frequency,
        entry.customUnit,
        entry.customStep,
        entry.count,
      );
      scheduleDates.forEach((dStr) => {
        allOccurrences.push({
          date: new Date(dStr),
          amount: entry.amount,
          type: entry.type,
        });
      });
    });

    // Sort chrono
    allOccurrences.sort((a, b) => a.date.getTime() - b.date.getTime());

    // Group into 12 periods (months from now)
    const now = new Date();
    for (let m = 1; m <= 12; m++) {
      const borderDate = new Date(now.getFullYear(), now.getMonth() + m, 1);

      // Filter occurrences taking place in this month window
      const applicable = allOccurrences.filter((o) => o.date < borderDate);

      // Compute total accumulated balance up to this border date
      let currentBalance = startingBalance;
      applicable.forEach((o) => {
        currentBalance += o.type === "profit" ? o.amount : -o.amount;
      });

      points.push({
        name: months[(now.getMonth() + m) % 12],
        val: currentBalance,
      });
    }

    return points;
  }, [startingBalance, entries]);

  // Compile coordinates string for SVG area drawing
  const svgAttributes = useMemo(() => {
    const width = 500;
    const height = 180;
    const values = chartPointsData.map((p) => p.val);
    const min = Math.min(...values, 0);
    const max = Math.max(...values, 100);
    const range = max - min || 1;

    const points = chartPointsData.map((pt, idx) => {
      const x = (idx / (chartPointsData.length - 1)) * (width - 40) + 20;
      const y = height - ((pt.val - min) / range) * (height - 50) - 25;
      return { x, y, name: pt.name, val: pt.val };
    });

    const polylinePath = points.map((p) => `${p.x},${p.y}`).join(" L ");
    const areaPath = `M ${points[0].x},${height} L ${polylinePath} L ${points[points.length - 1].x},${height} Z`;

    return {
      polylinePath: `M ${polylinePath}`,
      areaPath,
      points,
      width,
      height,
    };
  }, [chartPointsData]);

  return (
    <div
      id="calculator-workspace"
      className="p-8 max-w-7xl mx-auto space-y-8 font-sans"
    >
      {/* Title Header */}
      <div>
        <h2
          id="calculator-heading"
          className="text-2xl font-black tracking-tight text-slate-900"
        >
          What-If Money Calculator
        </h2>
        <p className="text-sm text-slate-600 max-w-2xl mt-1.5 leading-relaxed font-sans font-medium">
          Try out what-if tests with your money! See how buying a new phone,
          getting a job, or setting up a monthly subscription changes your
          savings over time without messing with your actual budget.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Scenario Config & Entry forms (Left column, takes 2 spans) */}
        <div className="lg:col-span-2 space-y-6">
          {/* Section 01: Select Financial Base */}
          <div
            id="selection-financial-base"
            className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm"
          >
            <h4 className="text-xs font-bold text-slate-600 uppercase tracking-widest mb-4">
              1. Choose Your Starting Money
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
              {/* Option A: Existing Budget */}
              <button
                type="button"
                onClick={() => setBaseType("existing")}
                className={`p-4 rounded-xl border text-left flex items-start gap-3 transition-all cursor-pointer ${
                  baseType === "existing"
                    ? "border-brand-500 bg-brand-500/10 ring-1 ring-brand-500"
                    : "border-slate-200 bg-slate-50 hover:border-slate-400"
                }`}
              >
                <div
                  className={`p-2 rounded mt-1 shrink-0 ${baseType === "existing" ? "bg-brand-700 text-white" : "bg-white text-slate-600"}`}
                >
                  <Briefcase className="w-5 h-5" />
                </div>
                <div>
                  <h5 className="font-bold text-sm text-slate-900">
                    Use My Actual Budget
                  </h5>
                  <p className="text-xs text-slate-600 mt-1 lines-2 font-normal leading-normal font-sans">
                    Start with your actual cash boxes and ongoing recurring
                    costs automatically.
                  </p>
                </div>
              </button>

              {/* Option B: Custom Balance */}
              <button
                type="button"
                onClick={() => setBaseType("custom")}
                className={`p-4 rounded-xl border text-left flex items-start gap-3 transition-all cursor-pointer ${
                  baseType === "custom"
                    ? "border-brand-500 bg-brand-500/10 ring-1 ring-brand-500"
                    : "border-slate-200 bg-slate-50 hover:border-slate-400"
                }`}
              >
                <div
                  className={`p-2 rounded mt-1 shrink-0 ${baseType === "custom" ? "bg-brand-700 text-white" : "bg-white text-slate-600"}`}
                >
                  <DollarSign className="w-5 h-5" />
                </div>
                <div>
                  <h5 className="font-bold text-sm text-slate-900">
                    Start with Custom Amount
                  </h5>
                  <p className="text-xs text-slate-600 mt-1 lines-2 font-normal leading-normal font-sans">
                    Make up a starting amount of money from scratch.
                  </p>
                </div>
              </button>
            </div>

            {/* Input fields based on baseType selection */}
            {baseType === "existing" ? (
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-600">
                  Choose budget box to use
                </label>
                <select
                  value={selectedBudget}
                  onChange={(e) => setSelectedBudget(e.target.value)}
                  className="w-full max-w-sm px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-800 outline-none font-medium focus:border-brand-500 transition-all cursor-pointer"
                >
                  {budgetList.map((bg) => (
                    <option key={bg.name} value={bg.name}>
                      {bg.name} — ({formatCurrency(bg.balance)})
                    </option>
                  ))}
                  {budgetList.length === 0 && (
                    <option value="">No Active Budgets Available</option>
                  )}
                </select>
              </div>
            ) : (
              <div className="max-w-sm space-y-1">
                <label className="text-xs font-bold text-slate-600 block uppercase tracking-widest">
                  Starting Money ($)
                </label>
                <input
                  type="number"
                  placeholder="e.g. 15000"
                  value={customBalance}
                  onChange={(e) => setCustomBalance(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 font-mono tracking-tight font-medium outline-none focus:border-brand-500 transition-all"
                />
              </div>
            )}
          </div>

          {/* Section 02: Scenario Builder Form */}
          <div
            id="scenario-builder"
            className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm"
          >
            <h4 className="text-xs font-bold text-slate-600 uppercase tracking-widest mb-4">
              2. Add What-If Items
            </h4>

            <form onSubmit={handleAddEntry} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Type Parameter */}
                <div>
                  <label className="text-xs font-bold text-slate-600 uppercase tracking-widest mb-1 block">
                    Type
                  </label>
                  <select
                    value={formType}
                    onChange={(e) =>
                      setFormType(e.target.value as "profit" | "expense")
                    }
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:border-brand-500 font-medium outline-none cursor-pointer"
                  >
                    <option value="expense">Expense (You pay)</option>
                    <option value="profit">Income (You get paid)</option>
                  </select>
                </div>

                {/* Frequency selector */}
                <div>
                  <label className="text-xs font-bold text-slate-600 uppercase tracking-widest mb-1 block">
                    How often
                  </label>
                  <select
                    value={formFreq}
                    onChange={(e) => setFormFreq(e.target.value as any)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:border-brand-500 font-medium outline-none cursor-pointer"
                  >
                    <option value="o">Just once</option>
                    <option value="d">Every day</option>
                    <option value="w">Every week</option>
                    <option value="b">Every two weeks</option>
                    <option value="m">Every month</option>
                    <option value="y">Every year</option>
                    <option value="c">Custom timing</option>
                  </select>
                </div>

                {/* Amount input field */}
                <div>
                  <label className="text-xs font-bold text-slate-600 tracking-widest uppercase mb-1 block">
                    Amount ($)
                  </label>
                  <input
                    type="number"
                    required
                    placeholder="e.g. 500"
                    value={formAmount}
                    onChange={(e) => setFormAmount(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 font-mono focus:border-brand-500 outline-none transition-all"
                  />
                </div>
              </div>{" "}
              {/* Collapsible custom recurrence options matching Python program units */}
              {formFreq === "c" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200 border-dashed animate-fade-in text-xs">
                  <div>
                    <label className="font-bold text-slate-600 block mb-1">
                      Custom Unit
                    </label>
                    <select
                      value={customUnit}
                      onChange={(e) => setCustomUnit(e.target.value as any)}
                      className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900"
                    >
                      <option value="days">Days</option>
                      <option value="weeks">Weeks</option>
                      <option value="months">Months</option>
                      <option value="years">Years</option>
                    </select>
                  </div>
                  <div>
                    <label className="font-bold text-slate-600 block mb-1">
                      Repeat Every (Interval)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={customStep}
                      onChange={(e) => setCustomStep(e.target.value)}
                      className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 font-mono"
                    />
                  </div>
                </div>
              )}
              {/* Optional Date Selection */}
              <div className="p-4 bg-slate-50/40 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center gap-4 transition-all">
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="include-start-date-checkbox"
                    checked={provideDate}
                    onChange={(e) => setProvideDate(e.target.checked)}
                    className="w-4 h-4 text-brand-700 bg-white border-slate-200 rounded focus:ring-brand-500 accent-brand-600 cursor-pointer"
                  />
                  <label
                    htmlFor="include-start-date-checkbox"
                    className="text-xs font-bold text-slate-700 cursor-pointer select-none"
                  >
                    Choose to enter specific date for this transaction
                  </label>
                </div>

                {provideDate && (
                  <div className="flex items-center gap-2.5 animate-fade-in sm:ml-auto">
                    <span className="text-xs uppercase font-bold text-slate-600 tracking-wider">
                      Start Date:
                    </span>
                    <input
                      type="date"
                      required={provideDate}
                      value={formStartDate}
                      onChange={(e) => setFormStartDate(e.target.value)}
                      className="px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-900 outline-none focus:border-brand-500 font-mono"
                    />
                  </div>
                )}
              </div>
              {/* Description & count rows */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                <div className="md:col-span-2">
                  <label className="text-xs font-bold text-slate-600 uppercase tracking-widest mb-1 block">
                    Description
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={40}
                    placeholder="e.g. Bonus, new office upgrade, rent dues..."
                    value={formDesc}
                    onChange={(e) => setFormDesc(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-500 focus:border-brand-500 outline-none"
                  />
                </div>

                {/* Scheduled Count */}
                {formFreq !== "o" && (
                  <div>
                    <label className="text-xs font-bold text-slate-600 uppercase tracking-widest mb-1 block">
                      Number of times
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      placeholder="e.g. 12"
                      value={formCount}
                      onChange={(e) => setFormCount(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 font-mono focus:border-brand-500 outline-none"
                    />
                  </div>
                )}

                {/* Submissions button */}
                <div className="w-full flex flex-col gap-2">
                  {errorText && (
                    <p className="text-xs text-brand-700 font-semibold bg-brand-500/10 border border-brand-500/20 px-3 py-1.5 rounded-lg animate-fade-in font-sans">
                      ⚠ {errorText}
                    </p>
                  )}
                  <button
                    type="submit"
                    className="w-full py-2 bg-brand-700 hover:bg-brand-600 text-white text-xs font-bold uppercase rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-sm shadow-brand-700/20"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add Entry</span>
                  </button>
                </div>
              </div>
            </form>

            {/* Scrolling checklist of current sandbox entries */}
            <div className="mt-6 border-t border-slate-200 pt-6">
              <div className="flex items-center justify-between mb-3 text-xs font-semibold text-slate-600">
                <span>What-If List ({entries.length})</span>
                {entries.length > 0 && (
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={handleExportCSV}
                      className="text-emerald-700 hover:text-emerald-700 font-bold hover:underline cursor-pointer flex items-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export CSV / Excel</span>
                    </button>
                    <span className="text-slate-800">|</span>
                    <button
                      type="button"
                      onClick={handleClearScenario}
                      className="text-brand-700 hover:text-brand-700 font-bold hover:underline cursor-pointer"
                    >
                      Clear All
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {entries.map((entry) => {
                  const isProfit = entry.type === "profit";
                  return (
                    <div
                      key={entry.id}
                      className="p-3 rounded-xl border border-slate-200 hover:border-slate-300 bg-slate-50/60 flex items-center justify-between gap-3 text-xs transition-colors"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`w-2 h-2 rounded-full ${isProfit ? "bg-emerald-500" : "bg-red-500"}`}
                        />
                        <div>
                          <p className="font-bold text-slate-900">
                            {entry.description}
                          </p>
                          <p className="text-xs text-slate-600 mt-0.5">
                            Repeat:{" "}
                            <span className="font-semibold uppercase text-brand-700">
                              {entry.frequency === "o"
                                ? "Once"
                                : entry.frequency}
                            </span>
                            {entry.frequency !== "o" &&
                              ` • Running ${entry.count} times`}
                            {entry.startDate
                              ? ` • Starts: ${entry.startDate}`
                              : ` • No Date`}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-4">
                        <span
                          className={`font-mono font-bold ${isProfit ? "text-emerald-700" : "text-red-700"}`}
                        >
                          {isProfit ? "+" : "-"}
                          {formatCurrency(entry.amount)}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDeleteEntry(entry.id)}
                          className="p-1 hover:bg-slate-100 rounded text-slate-500 hover:text-brand-700 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}

                {entries.length === 0 && (
                  <div className="py-6 border-2 border-dashed border-slate-200 bg-slate-50/40 rounded-xl text-center text-xs text-slate-600 font-sans italic">
                    Your checklist is empty! Add some what-if items using the
                    form above.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* 12-Month Projection Sidebar Summary & area chart trend (Right column, takes 1 span) */}
        <div className="space-y-6">
          {/* Hypothetical 12-Month Projection */}
          <div
            id="hypothetical-projection"
            className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm text-xs"
          >
            <h4 className="text-xs font-bold text-slate-600 uppercase tracking-widest mb-4">
              What-If Year Trend
            </h4>

            <div className="space-y-3.5">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <span className="text-slate-600 font-sans">Start Amount</span>
                <span className="font-bold font-mono text-slate-900">
                  {formatCurrency(startingBalance)}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <span className="text-slate-600 font-sans">
                  Money You Will Get
                </span>
                <span className="font-semibold font-mono text-emerald-700">
                  +{formatCurrency(scenarioStats.projectedAdditions)}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <span className="text-slate-600 font-sans">
                  Money You Will Spend
                </span>
                <span className="font-semibold font-mono text-red-700">
                  -{formatCurrency(scenarioStats.projectedExpenses)}
                </span>
              </div>
              <div className="flex flex-col gap-1 pt-3">
                <span className="text-xs font-bold text-slate-600 uppercase tracking-widest font-sans">
                  Ending Money (EST.)
                </span>
                <p className="text-2xl font-black font-mono tracking-tight text-slate-900 mt-1">
                  {formatCurrency(scenarioStats.endingBalance)}
                </p>

                {/* Progress trend status metrics */}
                <div className="mt-3">
                  <div className="w-full bg-slate-50 rounded-full h-1.5 relative overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${scenarioStats.changePercentage >= 0 ? "bg-emerald-500" : "bg-red-500"}`}
                      style={{
                        width: `${Math.min(Math.max(50 + scenarioStats.changePercentage * 0.5, 5), 100)}%`,
                      }}
                    />
                  </div>
                  <p className="text-xs text-slate-600 mt-2 font-sans font-medium">
                    This is a{" "}
                    <strong
                      className={
                        scenarioStats.changePercentage >= 0
                          ? "text-emerald-700"
                          : "text-red-700"
                      }
                    >
                      {Math.abs(scenarioStats.changePercentage).toFixed(1)}%{" "}
                      {scenarioStats.changePercentage >= 0
                        ? "increase"
                        : "decrease"}
                    </strong>{" "}
                    compared to your starting stash of money.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Forecast Trend Chart Area matching screengrab 3 layout */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
            <h4 className="text-xs font-bold text-slate-600 uppercase tracking-widest mb-3 flex items-center gap-1.5 font-sans">
              <TrendingUp className="w-3.5 h-3.5 text-brand-700 font-sans" />
              <span>How Your Savings Will look</span>
            </h4>

            {/* Custom Responsive SVG Chart */}
            <div className="h-44 w-full relative pt-2">
              <svg
                className="w-full h-full"
                viewBox={`0 0 ${svgAttributes.width} ${svgAttributes.height}`}
                preserveAspectRatio="none"
              >
                <defs>
                  <linearGradient id="chart-grad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#16694a" stopOpacity="0.25" />
                    <stop
                      offset="100%"
                      stopColor="#16694a"
                      stopOpacity="0.00"
                    />
                  </linearGradient>
                </defs>

                {/* Horizontal gridlines */}
                <line
                  x1="20"
                  y1="45"
                  x2="480"
                  y2="45"
                  stroke="#dce4df"
                  strokeWidth="1"
                  strokeDasharray="4 4"
                />
                <line
                  x1="20"
                  y1="90"
                  x2="480"
                  y2="90"
                  stroke="#dce4df"
                  strokeWidth="1"
                  strokeDasharray="4 4"
                />
                <line
                  x1="20"
                  y1="135"
                  x2="480"
                  y2="135"
                  stroke="#dce4df"
                  strokeWidth="1"
                  strokeDasharray="4 4"
                />

                {/* Shard Area */}
                <path d={svgAttributes.areaPath} fill="url(#chart-grad)" />

                {/* Line string */}
                <path
                  d={svgAttributes.polylinePath}
                  fill="none"
                  stroke="#16694a"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />

                {/* Node dots */}
                {svgAttributes.points.map((pt, i) => (
                  <g key={i} className="group cursor-pointer">
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r="3.5"
                      fill="#16694a"
                      stroke="#ffffff"
                      strokeWidth="1.5"
                    />
                    {/* Hover coordinates display tooltip */}
                    <text
                      x={pt.x}
                      y={pt.y - 12}
                      className="text-[8px] font-sans font-bold bg-slate-50 fill-slate-900 text-center text-slate-900 pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity text-anchor-middle"
                      textAnchor="middle"
                    >
                      {formatCurrency(pt.val).split(".")[0]}
                    </text>
                  </g>
                ))}
              </svg>
            </div>

            {/* Custom SVG Labels */}
            <div className="flex justify-between text-xs font-bold text-slate-500 tracking-wider uppercase mt-1 px-2 font-mono">
              {chartPointsData.map((pt, i) => (
                <span key={i}>{pt.name}</span>
              ))}
            </div>
          </div>

          {/* Quick suggestions optimizer box to add fidelity */}
          <div
            id="quick-optimizer-tip"
            className="bg-brand-50 border border-brand-500/15 rounded-2xl p-5 space-y-3"
          >
            <h5 className="font-bold text-xs text-brand-700 flex items-center gap-1.5 uppercase tracking-widest text-xs font-sans">
              <Lightbulb className="w-4 h-4 text-amber-700 animate-pulse font-sans" />
              <span>Smart Money Tips</span>
            </h5>
            <p className="text-xs text-slate-600 font-sans leading-relaxed font-medium">
              Here are some quick tips based on your what-if items:
            </p>
            <ul className="text-xs text-slate-600 font-sans space-y-1.5 list-disc pl-4 leading-normal font-medium">
              <li>
                Putting some extra cash in a simple high-interest savings box
                can grow your money by{" "}
                <span className="font-bold text-emerald-700">+$120.00/mo</span>.
              </li>
              <li>
                Canceling streaming or game subscriptions you don't use can save
                you up to{" "}
                <span className="font-bold text-brand-700">$14.99/mo</span>.
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
