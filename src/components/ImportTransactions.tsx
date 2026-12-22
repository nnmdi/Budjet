import { parseCSV, moneyFromCSV, dateFromCSV } from "../domain/csv";
import { useState, useRef, DragEvent, ChangeEvent } from "react";
import {
  UploadCloud,
  FileSpreadsheet,
  Trash2,
  CheckCircle,
  AlertTriangle,
  Check,
  Plus,
  TrendingUp,
  Sparkles,
  Info,
  ChevronDown,
  ArrowRight,
  ShieldCheck,
  Search,
  CheckCircle2,
} from "lucide-react";
import { Transaction } from "../types";
import { formatCurrency } from "../utils";
import { transactionClassifier } from "../utils/transactionClassifier";

interface ImportTransactionsProps {
  existingBudgets: string[];
  onImportComplete: (
    finalTransactions: Transaction[],
    autoCreateBudgets: string[],
  ) => void;
  onCancel: () => void;
}

interface ParsedRow {
  index: number;
  rawDate: string;
  rawDescription: string;
  rawAmount: string;
  rawType?: string; // profit, expense, credit, debit etc
  rawBudget?: string;
  // Normalized / Sanitized state
  date: string;
  description: string;
  amount: number;
  type: "profit" | "expense";
  budget: string;
  isExcluded: boolean;
  isCustomBudget: boolean; // if mapped budget is currently non-existent
}

// Map simple types from user string
function normalizeType(typeStr: string, amount: number): "profit" | "expense" {
  const norm = typeStr.toLowerCase().trim();
  if (["income", "profit", "credit", "deposit", "in"].includes(norm))
    return "profit";
  if (["expense", "debit", "payment", "out", "charge"].includes(norm))
    return "expense";
  throw new Error("Unrecognized transaction type: " + typeStr);
}

// Generate an elegant unique key ID
const makeId = () => crypto.randomUUID();

export default function ImportTransactions({
  existingBudgets,
  onImportComplete,
  onCancel,
}: ImportTransactionsProps) {
  const [positiveIsExpense, setPositiveIsExpense] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [fileLoaded, setFileLoaded] = useState<boolean>(false);
  const [fileName, setFileName] = useState<string>("");
  const [parsedRows, setParsedRows] = useState<ParsedRow[]>([]);
  const [allBudgets, setAllBudgets] = useState<string[]>(existingBudgets);
  const [successCount, setSuccessCount] = useState<number>(0);
  const [errorText, setErrorText] = useState<string>("");

  // Custom column mapping states if files have irregular headers
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawLines, setRawLines] = useState<string[][]>([]);
  const [mappings, setMappings] = useState({
    dateCol: -1,
    descCol: -1,
    amountCol: -1,
    typeCol: -1,
    budgetCol: -1,
  });

  const [hasUnrecognizedBudgets, setHasUnrecognizedBudgets] =
    useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Process raw lines based on mapped indices
  const processMappedLines = (
    headersList: string[],
    dataRows: string[][],
    colIndices: typeof mappings,
    expenseConvention = positiveIsExpense,
  ) => {
    const rows: ParsedRow[] = [],
      errors: string[] = [];
    dataRows.forEach((cols, idx) => {
      try {
        if (
          colIndices.descCol < 0 ||
          colIndices.amountCol < 0 ||
          colIndices.dateCol < 0
        )
          throw new Error("Map date, description and amount columns.");
        const rawDate = cols[colIndices.dateCol] || "",
          rawDescription = cols[colIndices.descCol] || "",
          rawAmount = cols[colIndices.amountCol] || "",
          rawType = cols[colIndices.typeCol] || "",
          rawBudget = cols[colIndices.budgetCol] || "";
        const amount = moneyFromCSV(rawAmount),
          date = dateFromCSV(rawDate),
          description = rawDescription.trim();
        if (!description) throw new Error("Description is empty.");
        const type = rawType
          ? normalizeType(rawType, amount)
          : amount > 0 === expenseConvention
            ? "expense"
            : "profit";
        const budget =
          rawBudget.trim() ||
          transactionClassifier.classify(description).category ||
          "General";
        rows.push({
          index: idx,
          rawDate,
          rawDescription,
          rawAmount,
          rawType,
          rawBudget,
          date,
          description,
          amount: Math.abs(amount),
          type,
          budget,
          isExcluded: false,
          isCustomBudget: !existingBudgets.includes(budget),
        });
      } catch (e) {
        errors.push(`Row ${idx + 2}: ${(e as Error).message}`);
      }
    });
    setParsedRows(rows);
    setHasUnrecognizedBudgets(rows.some((r) => r.isCustomBudget));
    setErrorText(
      errors.length
        ? `${errors.length} rejected row(s). ${errors.slice(0, 3).join(" ")} Fix the source file to include those records.`
        : "",
    );
  };

  // Perform core CSV scanning and detect columns
  const parseFileContent = (text: string) => {
    setErrorText("");
    let table: string[][];
    try {
      table = parseCSV(text);
    } catch (e) {
      setErrorText((e as Error).message);
      return;
    }
    if (table.length < 2) {
      setErrorText("CSV needs a header and data rows.");
      return;
    }
    const headerRowCells = table[0],
      bodyRowsCells = table.slice(1);

    setHeaders(headerRowCells);
    setRawLines(bodyRowsCells);

    // Dynamic auto matcher heuristics
    let dCol = -1,
      descCol = -1,
      amtCol = -1,
      tCol = -1,
      bgCol = -1;

    headerRowCells.forEach((header, idx) => {
      const h = header.toLowerCase().replace(/[\s\_\-]/g, "");

      if (
        h.includes("date") ||
        h.includes("time") ||
        h.includes("timestamp") ||
        h.includes("created")
      ) {
        dCol = idx;
      } else if (
        h.includes("desc") ||
        h.includes("payee") ||
        h.includes("memo") ||
        h.includes("details") ||
        h.includes("merchant") ||
        h.includes("name") ||
        h.includes("title")
      ) {
        descCol = idx;
      } else if (
        h.includes("amount") ||
        h.includes("value") ||
        h.includes("cost") ||
        h.includes("sum") ||
        h.includes("charge") ||
        h.includes("spent") ||
        h.includes("received")
      ) {
        amtCol = idx;
      } else if (
        h.includes("type") ||
        h.includes("creditdebit") ||
        h.includes("drcr") ||
        h.includes("method")
      ) {
        tCol = idx;
      } else if (
        h.includes("budget") ||
        h.includes("category") ||
        h.includes("bucket") ||
        h.includes("pot") ||
        h.includes("ledger")
      ) {
        bgCol = idx;
      }
    });

    // fallback matching standard positions
    if (descCol === -1) {
      // try scanning first col with text
      descCol = headerRowCells.length > 1 ? 1 : 0;
    }
    if (amtCol === -1) {
      amtCol = headerRowCells.length > 2 ? 2 : 1;
    }

    const initialMap = {
      dateCol: dCol,
      descCol: descCol,
      amountCol: amtCol,
      typeCol: tCol,
      budgetCol: bgCol,
    };

    setMappings(initialMap);
    processMappedLines(headerRowCells, bodyRowsCells, initialMap);
    setFileLoaded(true);
  };

  const handleDrag = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      setFileName(file.name);

      const reader = new FileReader();
      reader.onload = (event) => {
        if (event.target && event.target.result) {
          parseFileContent(event.target.result as string);
        }
      };
      reader.readAsText(file);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setFileName(file.name);

      const reader = new FileReader();
      reader.onload = (event) => {
        if (event.target && event.target.result) {
          parseFileContent(event.target.result as string);
        }
      };
      reader.readAsText(file);
    }
  };

  const triggerFileSelect = () => {
    if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  // Re-process when column selections change
  const handleMappingChange = (field: keyof typeof mappings, val: number) => {
    const updated = { ...mappings, [field]: val };
    setMappings(updated);
    processMappedLines(headers, rawLines, updated);
  };

  const toggleRowExcluded = (index: number) => {
    setParsedRows((prev) => {
      const next = prev.map((row) =>
        row.index === index ? { ...row, isExcluded: !row.isExcluded } : row,
      );

      // Re-evaluate unrecognized budget warnings
      const activeRows = next.filter((r) => !r.isExcluded);
      const unrecognizedFound = activeRows.some(
        (r) => !existingBudgets.includes(r.budget),
      );
      setHasUnrecognizedBudgets(unrecognizedFound);

      return next;
    });
  };

  const updateRowBudget = (index: number, newB: string) => {
    setParsedRows((prev) => {
      const next = prev.map((row) => {
        if (row.index === index) {
          const isCustom = !existingBudgets.includes(newB);
          return { ...row, budget: newB, isCustomBudget: isCustom };
        }
        return row;
      });

      // Re-evaluate unrecognized budget warnings
      const activeRows = next.filter((r) => !r.isExcluded);
      const unrecognizedFound = activeRows.some(
        (r) => !existingBudgets.includes(r.budget),
      );
      setHasUnrecognizedBudgets(unrecognizedFound);

      return next;
    });
  };

  const updateRowType = (index: number, type: "profit" | "expense") => {
    setParsedRows((prev) =>
      prev.map((row) => (row.index === index ? { ...row, type } : row)),
    );
  };

  const updateRowDescription = (index: number, txt: string) => {
    setParsedRows((prev) =>
      prev.map((row) =>
        row.index === index ? { ...row, description: txt } : row,
      ),
    );
  };

  const updateRowAmount = (index: number, amtStr: string) => {
    const amt = Math.abs(parseFloat(amtStr) || 0);
    setParsedRows((prev) =>
      prev.map((row) => (row.index === index ? { ...row, amount: amt } : row)),
    );
  };

  // Generate synthetic Demo banking CSV instantly!
  const loadDemoCSV = () => {
    const csvContent = `Date,Merchant,Amount,Category,Type
2026-06-15,Starbucks Coffee Premium,$8.45,Coffee & Drinks,Debit
2026-06-14,Whole Foods Organic Market,$124.50,Groceries,Debit
2026-06-13,Monthly Payroll Bonus,$450.00,Salary Income,Credit
2026-06-13,Netflix Streaming Sub,$15.99,Media Entertainment,Debit
2026-06-12,Gym Monthly Fee,$45.00,Health,Debit
2026-06-11,Chevron Gasoline Refill,$62.00,Transport,Debit
2026-06-10,Atm Cash Reward Refund,$20.00,General,Credit`;

    setFileName("starbucks_wholefoods_bonus.csv");
    parseFileContent(csvContent);
  };

  // Perform Final committing analysis import
  const handleCommitImport = () => {
    setErrorText("");
    const activeRows = parsedRows.filter((r) => !r.isExcluded);
    if (activeRows.length === 0) {
      setErrorText("No active transactions marked to import!");
      return;
    }

    // Determine budgets to create
    const missingBudgets: string[] = [];
    activeRows.forEach((row) => {
      if (
        !existingBudgets.includes(row.budget) &&
        !missingBudgets.includes(row.budget)
      ) {
        missingBudgets.push(row.budget);
      }
    });

    // Structure Transaction list elements conform to application design
    const transactionsToImport: Transaction[] = activeRows.map((row) => ({
      id: "tx-" + makeId(),
      budget: row.budget,
      date: row.date,
      type: row.type,
      amount: row.amount,
      description: row.description,
      recurrence: "one-time",
    }));

    onImportComplete(transactionsToImport, missingBudgets);
  };

  // Pre-analyze active metrics
  const activeRows = parsedRows.filter((r) => !r.isExcluded);
  const totalExpense = activeRows
    .filter((r) => r.type === "expense")
    .reduce((sum, r) => sum + r.amount, 0);
  const totalIncome = activeRows
    .filter((r) => r.type === "profit")
    .reduce((sum, r) => sum + r.amount, 0);
  const netImpact = totalIncome - totalExpense;

  const missingBudgetCandidateList = Array.from(
    new Set(
      activeRows
        .filter((r) => !existingBudgets.includes(r.budget))
        .map((r) => r.budget),
    ),
  );

  return (
    <div
      id="import-module-panel"
      className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xl space-y-6 text-slate-900 font-sans"
    >
      <label className="block text-xs text-slate-700">
        <input
          type="checkbox"
          checked={positiveIsExpense}
          onChange={(e) => {
            setPositiveIsExpense(e.target.checked);
            if (fileLoaded)
              processMappedLines(headers, rawLines, mappings, e.target.checked);
          }}
        />{" "}
        Positive amounts mean expenses (use for credit-card statements; ignored
        when a Type column is mapped).
      </label>
      {/* Header Panel */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-brand-500/10 text-brand-700 border border-brand-500/20 rounded-lg">
              <FileSpreadsheet className="w-5 h-5" />
            </span>
            <div>
              <h3 className="text-base font-bold text-slate-900 tracking-tight flex items-center gap-1.5 leading-snug">
                Unified Statement Importer
                <span className="text-xs font-extrabold uppercase px-1.5 py-0.5 rounded bg-brand-500/10 text-brand-700 border border-brand-500/20 tracking-wider">
                  Instant AI Sync
                </span>
              </h3>
              <p className="text-xs text-slate-600 font-medium">
                Instantly parse debit/credit statements and train classification
                weights in 1-click
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 self-stretch sm:self-auto">
          {!fileLoaded && (
            <button
              type="button"
              onClick={loadDemoCSV}
              className="px-3 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 hover:text-slate-900 text-xs font-bold rounded-lg transition-colors cursor-pointer flex items-center gap-1"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-700" />
              <span>Load Sample Demo</span>
            </button>
          )}
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 hover:text-slate-900 text-xs font-bold rounded-lg transition-colors cursor-pointer"
          >
            Back to Wallet
          </button>
        </div>
      </div>

      {errorText && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-xs font-sans font-bold flex items-center justify-between gap-3 animate-fade-in">
          <span>⚠ {errorText}</span>
          <button
            onClick={() => setErrorText("")}
            className="text-slate-600 hover:text-slate-900 transition-colors cursor-pointer font-sans"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Sandbox Drag/Drop Area */}
      {!fileLoaded ? (
        <div
          onDragEnter={handleDrag}
          onDragOver={handleDrag}
          onDragLeave={handleDrag}
          onDrop={handleDrop}
          onClick={triggerFileSelect}
          className={`relative border-2 border-dashed rounded-2xl p-10 text-center transition-all cursor-pointer flex flex-col items-center justify-center space-y-4 ${
            dragActive
              ? "border-brand-500 bg-brand-500/5 shadow-inner shadow-brand-950/20"
              : "border-slate-200 bg-slate-50 hover:border-slate-300 hover:bg-slate-100/50"
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.txt,.tsv"
            onChange={handleFileChange}
            className="hidden"
          />

          <div className="p-4 bg-white border border-slate-200 rounded-full text-slate-600">
            <UploadCloud className="w-8 h-8 animate-pulse text-brand-700" />
          </div>

          <div className="space-y-1">
            <p className="text-sm font-bold text-slate-900">
              Drag & drop your bank statement here
            </p>
            <p className="text-xs text-slate-600 max-w-sm mx-auto">
              Supports standard generic{" "}
              <span className="font-mono text-slate-600 font-semibold">
                .csv
              </span>{" "}
              statements exported from Chase, Wells Fargo, Revolut, Cash App or
              personal ledgers.
            </p>
          </div>

          <span className="px-4 py-2 bg-brand-700 hover:bg-brand-600 text-xs font-bold uppercase tracking-wider rounded-xl transition-all shadow-md text-white">
            Browse Files on Disk
          </span>

          <div className="text-xs text-slate-500 pt-2 flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" /> Secure
            Sandbox: statement parsing occurs 100% locally in your secure client
            tab.
          </div>
        </div>
      ) : (
        /* Active Processing Workbench */
        <div id="workbench-arena" className="space-y-6">
          {/* File summary and Column Mappers */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Column Mapper unit */}
            <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl space-y-3.5 col-span-2">
              <div className="flex items-center gap-1.5 border-b border-slate-200 pb-2">
                <FileSpreadsheet className="w-4 h-4 text-brand-700" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900">
                  Column Mapping Settings
                </h4>
              </div>

              <p className="text-xs text-slate-600">
                We auto-detected columns based on cell headers! Adjust mappings
                if banking names are misaligned.
              </p>

              <div className="grid grid-cols-2 md:grid-cols-3 gap-3 pt-1">
                {/* Date select */}
                <div className="space-y-1 text-xs">
                  <label className="text-slate-600 block font-bold">
                    Date Column
                  </label>
                  <select
                    value={mappings.dateCol}
                    onChange={(e) =>
                      handleMappingChange("dateCol", parseInt(e.target.value))
                    }
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 text-slate-900 rounded text-xs outline-none focus:border-brand-500 cursor-pointer"
                  >
                    <option value={-1}>-- Ignore column --</option>
                    {headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h || `Col ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Description select */}
                <div className="space-y-1 text-xs">
                  <label className="text-slate-600 block font-bold">
                    Payee / Description
                  </label>
                  <select
                    value={mappings.descCol}
                    onChange={(e) =>
                      handleMappingChange("descCol", parseInt(e.target.value))
                    }
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 text-slate-900 rounded text-xs outline-none focus:border-brand-500 cursor-pointer font-bold"
                  >
                    <option value={-1}>-- Select Column --</option>
                    {headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h || `Col ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Amount select */}
                <div className="space-y-1 text-xs">
                  <label className="text-slate-600 block font-bold">
                    Amount Col ($)
                  </label>
                  <select
                    value={mappings.amountCol}
                    onChange={(e) =>
                      handleMappingChange("amountCol", parseInt(e.target.value))
                    }
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 text-slate-900 rounded text-xs outline-none focus:border-brand-500 cursor-pointer font-bold"
                  >
                    <option value={-1}>-- Select Column --</option>
                    {headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h || `Col ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Type select */}
                <div className="space-y-1 text-xs">
                  <label className="text-slate-600 block font-bold">
                    Flow Type Col (Optional)
                  </label>
                  <select
                    value={mappings.typeCol}
                    onChange={(e) =>
                      handleMappingChange("typeCol", parseInt(e.target.value))
                    }
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 text-slate-900 rounded text-xs outline-none focus:border-brand-500 cursor-pointer"
                  >
                    <option value={-1}>-- Auto detect by sign --</option>
                    {headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h || `Col ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Budget Column */}
                <div className="space-y-1 text-xs">
                  <label className="text-slate-600 block font-bold">
                    Budget Category Col
                  </label>
                  <select
                    value={mappings.budgetCol}
                    onChange={(e) =>
                      handleMappingChange("budgetCol", parseInt(e.target.value))
                    }
                    className="w-full px-2.5 py-1.5 bg-white border border-slate-200 text-slate-900 rounded text-xs outline-none focus:border-brand-500 cursor-pointer"
                  >
                    <option value={-1}>-- Use AI Smart Guesser --</option>
                    {headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h || `Col ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() => {
                      setFileLoaded(false);
                      setParsedRows([]);
                    }}
                    className="w-full py-1.5 px-3 bg-brand-500/10 hover:bg-brand-500/20 text-brand-700 font-bold text-xs uppercase tracking-wider rounded-lg border border-brand-500/20 transition-all cursor-pointer flex items-center justify-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Drop Statement</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Metrics and Health Check unit */}
            <div className="bg-slate-50 border border-slate-200 p-4 rounded-xl flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-center gap-1.5 border-b border-slate-200 pb-2 mb-2.5">
                  <TrendingUp className="w-4 h-4 text-emerald-700" />
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-900">
                    Import Summary Metrics
                  </h4>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Total Transactions:</span>
                    <span className="font-bold text-slate-900 font-mono">
                      {activeRows.length} logged
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Total Incoming (In):</span>
                    <span className="font-bold text-emerald-700 font-mono">
                      +{formatCurrency(totalIncome)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">
                      Total Outgoing (Out):
                    </span>
                    <span className="font-bold text-red-700 font-mono">
                      -{formatCurrency(totalExpense)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-2 font-bold">
                    <span className="text-slate-700">Net Impact:</span>
                    <span
                      className={`font-mono ${netImpact >= 0 ? "text-emerald-700" : "text-red-700"}`}
                    >
                      {netImpact >= 0 ? "+" : ""}
                      {formatCurrency(netImpact)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <p className="text-xs text-slate-500 font-mono flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                  Active statement: {fileName}
                </p>
              </div>
            </div>
          </div>

          {/* Missing budget warnings */}
          {hasUnrecognizedBudgets && missingBudgetCandidateList.length > 0 && (
            <div
              id="missing-categories-glowing-glow"
              className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl space-y-1 text-xs text-amber-700 animate-pulse"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4.5 h-4.5 text-amber-700 shrink-0" />
                <p className="font-bold text-slate-900">
                  Missing Budget Category Vaults Detected
                </p>
              </div>
              <p className="text-xs text-slate-700">
                We detected these categories in your file that do not exist in
                your wallet yet:{" "}
                <strong className="text-amber-700 font-mono">
                  {missingBudgetCandidateList.join(", ")}
                </strong>
                .
              </p>
              <p className="text-xs text-slate-600 font-medium">
                On importing, we will{" "}
                <strong className="text-slate-900 hover:underline cursor-pointer">
                  automatically provision
                </strong>{" "}
                these missing budgets for you with $0.00 base deposits!
              </p>
            </div>
          )}

          {/* Interactive grid container */}
          <div className="bg-slate-50/40 border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-3 bg-slate-50 text-xs font-bold text-slate-600 border-b border-slate-200 flex items-center justify-between">
              <span>Sanitize Raw Records before ledger insertion</span>
              <span className="text-slate-500 font-normal">
                Check / uncheck the leftmost boxes to exclude specific logs
              </span>
            </div>

            <div className="overflow-x-auto max-h-[340px] overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50/70 text-slate-600 border-b border-slate-200 uppercase text-xs font-bold tracking-wider">
                    <th className="p-2.5 w-10 text-center">Import</th>
                    <th className="p-2.5 w-24">Date</th>
                    <th className="p-2.5">Payee (Editable)</th>
                    <th className="p-2.5 w-24">Type</th>
                    <th className="p-2.5 w-32">Budget Category</th>
                    <th className="p-2.5 w-24 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-850">
                  {parsedRows.map((row) => (
                    <tr
                      key={row.index}
                      className={`transition-colors text-xs ${
                        row.isExcluded
                          ? "bg-slate-50/20 opacity-40 italic text-slate-500"
                          : row.isCustomBudget
                            ? "bg-indigo-50 hover:bg-indigo-50"
                            : "hover:bg-white/60"
                      }`}
                    >
                      {/* Checkbox */}
                      <td className="p-2 text-center">
                        <input
                          type="checkbox"
                          checked={!row.isExcluded}
                          onChange={() => toggleRowExcluded(row.index)}
                          className="rounded text-brand-700 bg-slate-50 border-slate-200 focus:ring-0 focus:ring-offset-0 w-3.5 h-3.5 cursor-pointer"
                        />
                      </td>

                      {/* Date */}
                      <td className="p-2 font-mono text-slate-600">
                        {row.date.slice(0, 10)}
                      </td>

                      {/* Payee / Description editable text field */}
                      <td className="p-2">
                        <input
                          type="text"
                          value={row.description}
                          disabled={row.isExcluded}
                          onChange={(e) =>
                            updateRowDescription(row.index, e.target.value)
                          }
                          className="w-full bg-white/50 border border-slate-200/80 rounded px-2 py-1 text-xs text-slate-900 placeholder-slate-600 focus:border-brand-500/50 outline-none transition-all disabled:bg-transparent disabled:border-transparent font-medium"
                        />
                      </td>

                      {/* Type toggle badge */}
                      <td className="p-2">
                        <button
                          type="button"
                          disabled={row.isExcluded}
                          onClick={() =>
                            updateRowType(
                              row.index,
                              row.type === "profit" ? "expense" : "profit",
                            )
                          }
                          className={`px-2 py-0.5 rounded text-xs font-bold tracking-wide uppercase transition-all flex items-center gap-1 cursor-pointer border ${
                            row.type === "profit"
                              ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/20"
                              : "bg-red-50 text-red-700 border-red-200"
                          }`}
                        >
                          {row.type === "profit" ? "IN (Profit)" : "OUT (Cost)"}
                        </button>
                      </td>

                      {/* Budget Dropdown or Missing label tag */}
                      <td className="p-2">
                        <div className="flex flex-col gap-1">
                          <select
                            value={row.budget}
                            disabled={row.isExcluded}
                            onChange={(e) =>
                              updateRowBudget(row.index, e.target.value)
                            }
                            className={`w-full px-2 py-1 bg-white border rounded text-xs outline-none focus:border-brand-500 cursor-pointer ${
                              row.isCustomBudget
                                ? "border-indigo-200 text-indigo-700 font-bold"
                                : "border-slate-200 text-slate-900"
                            }`}
                          >
                            {/* Existing options */}
                            {existingBudgets.map((b) => (
                              <option
                                key={b}
                                value={b}
                                className="bg-slate-50 text-slate-900"
                              >
                                {b}
                              </option>
                            ))}
                            {/* If its raw custom and not in existing */}
                            {row.isCustomBudget && (
                              <option value={row.budget}>
                                {row.budget} (New Budget)
                              </option>
                            )}

                            {row.budget !== "General" &&
                              !existingBudgets.includes("General") && (
                                <option
                                  value="General"
                                  className="bg-slate-50 text-slate-900"
                                >
                                  General
                                </option>
                              )}
                          </select>

                          {row.isCustomBudget && !row.isExcluded && (
                            <span className="text-xs text-indigo-700 font-semibold self-start tracking-wide uppercase flex items-center gap-0.5">
                              <Sparkles className="w-2.5 h-2.5 shrink-0" /> Will
                              Auto-create budget!
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Amount Input */}
                      <td className="p-2 text-right">
                        <div className="flex items-center justify-end gap-1 font-mono">
                          <span
                            className={`${row.type === "profit" ? "text-emerald-700" : "text-red-700"} font-bold`}
                          >
                            {row.type === "profit" ? "+" : "-"}
                          </span>
                          <input
                            type="text"
                            value={row.amount.toFixed(2)}
                            disabled={row.isExcluded}
                            onChange={(e) =>
                              updateRowAmount(row.index, e.target.value)
                            }
                            className="bg-white/50 border border-slate-200/80 rounded w-16 px-1.5 py-0.5 text-xs text-slate-900 text-right font-mono focus:border-brand-500/50 outline-none transition-all disabled:bg-transparent disabled:border-transparent font-semibold"
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Action Trigger Row */}
          <div className="flex items-center justify-between border-t border-slate-200 pt-4">
            <span className="text-slate-600 text-xs flex items-center gap-1 leading-snug">
              <CheckCircle2 className="w-4 h-4 text-emerald-700" />
              <span>
                Ready to submit{" "}
                <strong>{activeRows.length} transactions</strong> to your
                personal files.
              </span>
            </span>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setFileLoaded(false);
                  setParsedRows([]);
                }}
                className="px-4 py-2 border border-slate-200 hover:bg-slate-100 text-slate-600 hover:text-slate-900 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                Clear File
              </button>

              <button
                type="button"
                onClick={handleCommitImport}
                className="px-6 py-2.5 bg-brand-700 hover:bg-brand-600 text-white text-xs font-black uppercase tracking-wider rounded-xl transition-all shadow-md shadow-brand-700/20 cursor-pointer flex items-center gap-1.5"
              >
                <span>Commit Import</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
