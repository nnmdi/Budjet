import React, { useMemo, useState } from "react";
import type { Budget, Transaction } from "../types";
import { cents, todayIn } from "../domain/ledger";
import { formatCurrency } from "../utils";
import type { ScenarioPoint } from "../domain/advisoryScenario";
import {
  recordedBaseline,
  projectRecordedScenario,
  type ScenarioChange,
  type ScenarioFrequency,
} from "../domain/advisoryHistory";

interface Props {
  budgets: Record<string, Budget>;
  transactions: Transaction[];
  timeZone: string;
}
const dollars = (value: number) => formatCurrency(value / 100);
const chartMoney = (value: number) => new Intl.NumberFormat("en-US", {
  style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1,
}).format(value / 100);
const field = "w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#075E54]";
const baselineColor = "#142E34";
const scenarioColor = "#075E54";

function LineComparison({ start, points }: { start: number; points: ScenarioPoint[] }) {
  const series = [{ month: 0, baselineBalanceCents: start, scenarioBalanceCents: start }, ...points];
  const values = series.flatMap(p => [p.baselineBalanceCents, p.scenarioBalanceCents]);
  const lower = Math.min(0, ...values);
  const upper = Math.max(0, ...values);
  const min = lower === upper ? lower - 100 : lower;
  const max = lower === upper ? upper + 100 : upper;
  const left = 86, right = 688, top = 18, bottom = 226;
  const x = (month: number) => left + (month / points.length) * (right - left);
  const y = (value: number) => bottom - (value - min) / (max - min) * (bottom - top);
  const ticks = Array.from({ length: 5 }, (_, i) => min + (max - min) * i / 4);
  const labelStep = Math.ceil(points.length / 6);
  const labels = series.filter(p => p.month === 0 || p.month === points.length || (p.month % labelStep === 0 && points.length - p.month >= labelStep));
  const baselinePath = series.map(p => `${x(p.month)},${y(p.baselineBalanceCents)}`).join(" ");
  const scenarioPath = series.map(p => `${x(p.month)},${y(p.scenarioBalanceCents)}`).join(" ");

  return (
    <div>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs font-medium text-slate-700 mb-3">
        <span className="flex items-center gap-2"><span className="w-6 border-t-2 border-dashed border-[#142E34]" /> Unchanged baseline</span>
        <span className="flex items-center gap-2"><span className="w-6 border-t-2 border-[#075E54]" /> What-if scenario</span>
      </div>
      <div className="overflow-x-auto">
        <svg viewBox="0 0 720 262" className="w-full min-w-[520px]" role="img"
          aria-label={`Hypothetical balance comparison across ${points.length} months. Baseline ends at ${dollars(points[points.length - 1].baselineBalanceCents)}; scenario ends at ${dollars(points[points.length - 1].scenarioBalanceCents)}.`}>
          {ticks.map((tick, i) => (
            <g key={i}>
              <line x1={left} x2={right} y1={y(tick)} y2={y(tick)} stroke="#DCE5E2" strokeDasharray="3 5" />
              <text x={left - 12} y={y(tick) + 4} textAnchor="end" fill="#526568" fontSize="11">{chartMoney(tick)}</text>
            </g>
          ))}
          {min < 0 && max > 0 && <line x1={left} x2={right} y1={y(0)} y2={y(0)} stroke="#B65341" strokeWidth="1.25" />}
          <polyline points={baselinePath} fill="none" stroke={baselineColor} strokeWidth="2.8" strokeDasharray="7 5" strokeLinejoin="round" />
          <polyline points={scenarioPath} fill="none" stroke={scenarioColor} strokeWidth="2.8" strokeLinejoin="round" />
          {series.map(p => (
            <g key={p.month}>
              <circle cx={x(p.month)} cy={y(p.baselineBalanceCents)} r="2.8" fill="#fff" stroke={baselineColor}><title>{`Baseline: ${dollars(p.baselineBalanceCents)}`}</title></circle>
              <circle cx={x(p.month)} cy={y(p.scenarioBalanceCents)} r="2.8" fill={scenarioColor}><title>{`Scenario: ${dollars(p.scenarioBalanceCents)}`}</title></circle>
            </g>
          ))}
          {labels.map(p => <text key={p.month} x={x(p.month)} y={bottom + 23} textAnchor="middle" fill="#526568" fontSize="11">{p.month === 0 ? "Now" : `M${p.month}`}</text>)}
        </svg>
      </div>
    </div>
  );
}

function FlowComparison({ points }: { points: ScenarioPoint[] }) {
  const totals = [
    { label: "Income", baseline: points.reduce((s,p) => s + p.baselineIncomeCents, 0), scenario: points.reduce((s,p) => s + p.scenarioIncomeCents, 0) },
    { label: "Spending", baseline: points.reduce((s,p) => s + p.baselineSpendingCents, 0), scenario: points.reduce((s,p) => s + p.scenarioSpendingCents, 0) },
  ];
  const max = Math.max(1, ...totals.flatMap(t => [t.baseline, t.scenario]));
  return (
    <div className="space-y-5">
      {totals.map(t => (
        <div key={t.label} className="space-y-2">
          <h4 className="font-semibold text-sm text-slate-800">{t.label}</h4>
          {([{ label: "Baseline", value: t.baseline, color: baselineColor }, { label: "Scenario", value: t.scenario, color: scenarioColor }]).map(bar => (
            <div key={bar.label}>
              <div className="flex justify-between gap-2 text-xs text-slate-700 mb-1">
                <span>{bar.label}</span><span className="font-semibold tabular-nums">{dollars(bar.value)}</span>
              </div>
              <div className="h-2.5 rounded-full bg-[#E6EEEB]" aria-hidden="true">
                <div className="h-full rounded-full" style={{ backgroundColor: bar.color, width: `${bar.value / max * 100}%` }} />
              </div>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

export default function AdvisoryScenarioPanel({ budgets, transactions, timeZone }: Props) {
  const [horizon, setHorizon] = useState(6);
  const [amount, setAmount] = useState("");
  const [change, setChange] = useState<ScenarioChange>("reduce-spending");
  const [frequency, setFrequency] = useState<ScenarioFrequency>("monthly");
  const day = todayIn(timeZone);
  const history = useMemo(
    () => {
      try { return { data: recordedBaseline(budgets, transactions, timeZone), error: false }; }
      catch { return { data: null, error: true }; }
    },
    [budgets, transactions, timeZone, day],
  );
  const comparison = useMemo(() => {
    if (!history.data?.ready) return { result: null, error: "" };
    try {
      const value = amount === "" ? 0 : Number(amount);
      if (!Number.isFinite(value) || value < 0 || (amount !== "" && !/^\d+(\.\d{0,2})?$/.test(amount))) {
        return { result: null, error: "Enter a nonnegative dollar amount, with at most two decimal places." };
      }
      return { result: projectRecordedScenario(history.data, horizon, cents(value), change, frequency), error: "" };
    } catch {
      return { result: null, error: "That change exceeds the recorded income or spending, or the supported balance range." };
    }
  }, [history, amount, horizon, change, frequency]);
  const baseline = history.data;
  const result = comparison.result;

  return (
    <section id="advisory-scenario" className="max-w-7xl mx-auto space-y-5" aria-labelledby="advisory-scenario-heading">
      <div className="rounded-2xl bg-[#142E34] text-white p-5 sm:p-7">
        <p className="text-xs text-[#D6E98B] font-semibold">Read-only planning · Hypothetical</p>
        <h3 id="advisory-scenario-heading" className="text-2xl font-bold mt-2">What-if forecast</h3>
        <p className="mt-1.5 text-sm text-[#DCE9E6]">Compare the financial impact of a change without touching your accounts.</p>
      </div>

      {history.error ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5" role="status">The recorded ledger could not be analyzed safely. No forecast was produced.</div>
      ) : !baseline?.ready ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6" role="status">
          <h4 className="font-semibold text-slate-900">Not enough recorded history</h4>
          <p className="text-sm text-slate-600 mt-2">A projection needs recorded income and spending in each of the last three calendar months. Plaid is not connected yet.</p>
          <div className="grid sm:grid-cols-3 gap-3 mt-4">
            {baseline?.months.map(m => (
              <div key={m.month} className="rounded-xl border border-slate-200 p-3">
                <p className="font-semibold text-sm text-slate-800">{m.month}</p>
                <p className="mt-1 text-xs text-slate-600">{m.incomeCents > 0 && m.spendingCents > 0 ? "Income and spending recorded" : "Missing income or spending"}</p>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className="rounded-2xl bg-white border border-slate-200 p-5 sm:p-6 grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <label className="space-y-1.5 block text-sm font-medium text-slate-700">
              Hypothetical change
              <select className={field} value={change} onChange={e => setChange(e.target.value as ScenarioChange)}>
                <option value="reduce-spending">Spend less</option>
                <option value="increase-spending">Spend more</option>
                <option value="increase-income">Earn more</option>
                <option value="reduce-income">Earn less</option>
              </select>
            </label>
            <label className="space-y-1.5 block text-sm font-medium text-slate-700">
              Amount (USD)
              <input className={field} inputMode="decimal" placeholder="Enter amount" value={amount} onChange={e => setAmount(e.target.value)} />
            </label>
            <label className="space-y-1.5 block text-sm font-medium text-slate-700">
              Frequency
              <select className={field} value={frequency} onChange={e => setFrequency(e.target.value as ScenarioFrequency)}>
                <option value="monthly">Every month</option>
                <option value="once">Once, in month 1</option>
              </select>
            </label>
            <label className="space-y-1.5 block text-sm font-medium text-slate-700">
              Forecast horizon
              <select className={field} value={horizon} onChange={e => setHorizon(Number(e.target.value))}>
                {Array.from({ length: 36 }, (_, i) => i + 1).map(m => <option key={m} value={m}>{m} {m === 1 ? "month" : "months"}</option>)}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600 px-1">
            <span>Recorded baseline: {baseline.months[0].month} to {baseline.months[baseline.months.length - 1].month}</span>
            <span>Monthly income: <strong>{dollars(baseline.incomeCents)}</strong></span>
            <span>Monthly spending: <strong>{dollars(baseline.spendingCents)}</strong></span>
          </div>
          {comparison.error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{comparison.error}</div>}
          {result && (
            <>
              <div className="grid sm:grid-cols-3 gap-3" aria-live="polite">
                {[
                  { name: "Current balance", value: result.startingBalanceCents },
                  { name: "Projected scenario", value: result.final.scenarioBalanceCents },
                  { name: "Difference vs. baseline", value: result.final.differenceCents },
                ].map(metric => (
                  <div key={metric.name} className="rounded-xl bg-white border border-slate-200 p-4">
                    <p className="text-xs font-medium text-slate-600">{metric.name}</p>
                    <p className={`text-xl sm:text-2xl mt-1 font-bold tabular-nums break-words ${metric.value < 0 ? "text-[#B65341]" : "text-[#142E34]"}`}>{dollars(metric.value)}</p>
                  </div>
                ))}
              </div>
              <div className="grid xl:grid-cols-[2fr_1fr] gap-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-5 min-w-0">
                  <h4 className="text-base font-semibold text-slate-900 mb-4">Projected balance</h4>
                  <LineComparison start={result.startingBalanceCents} points={result.points} />
                  <p className="text-xs text-slate-600">Unchanged baseline: {dollars(result.final.baselineBalanceCents)} after {horizon} {horizon === 1 ? "month" : "months"}.</p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-5">
                  <h4 className="text-base font-semibold text-slate-900 mb-4">Total cash flow · {horizon} {horizon === 1 ? "month" : "months"}</h4>
                  <FlowComparison points={result.points} />
                </div>
              </div>
              {result.baselineNegativeMonths.length > 0 && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Unchanged baseline has a negative end-of-month balance in month{result.baselineNegativeMonths.length === 1 ? "" : "s"} {result.baselineNegativeMonths.join(", ")}.</p>}
              {result.scenarioNegativeMonths.length > 0 && <p role="status" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">Projected negative end-of-month balance in month{result.scenarioNegativeMonths.length === 1 ? "" : "s"} {result.scenarioNegativeMonths.join(", ")}.</p>}
              <details className="rounded-xl border border-slate-200 bg-white p-4">
                <summary className="cursor-pointer font-semibold text-sm text-slate-800">Monthly values</summary>
                <div className="overflow-x-auto mt-3"><table className="w-full text-sm text-left tabular-nums">
                  <thead><tr className="text-slate-600"><th scope="col" className="p-2">Month</th><th scope="col" className="p-2">Baseline</th><th scope="col" className="p-2">Scenario</th><th scope="col" className="p-2">Difference</th></tr></thead>
                  <tbody>{result.points.map(p => <tr key={p.month} className="border-t border-slate-100"><th scope="row" className="p-2">{p.month}</th><td className="p-2">{dollars(p.baselineBalanceCents)}</td><td className="p-2">{dollars(p.scenarioBalanceCents)}</td><td className="p-2">{dollars(p.differenceCents)}</td></tr>)}</tbody>
                </table></div>
              </details>
            </>
          )}
          <p className="text-xs text-slate-600 leading-relaxed px-1">Hypothetical estimate, not a validated prediction. Uses average recorded income and spending from three prior months in USD; excludes the current partial month and scheduled items. History may be incomplete, and internal transfers or upcoming bills are not separately identified. No account changes.</p>
        </>
      )}
    </section>
  );
}
