import { ArrowUpRight, Calculator } from "lucide-react";
interface Props {
  onRunCalculator: () => void;
  totalLiquidity: number;
}
export default function ProjectionInsights({ onRunCalculator }: Props) {
  return (
    <div
      id="projection-insights-card"
      className="bg-brand-50 rounded-2xl p-6 border border-brand-200 text-slate-900 space-y-2"
    >
      <div className="flex items-center gap-2">
        <Calculator className="planning-icon" size={19} aria-hidden="true" />
        <h4 className="text-lg font-bold">Plan ahead</h4>
      </div>
      <p className="text-sm text-slate-700 leading-relaxed">
        Model planned income and expenses without changing your ledger.
      </p>
      <button onClick={onRunCalculator} className="planning-action">
        Try What-If Calculator <ArrowUpRight size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
