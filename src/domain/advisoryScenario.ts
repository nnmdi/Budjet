/**
 * Read-only hypothetical cash-flow comparison.
 * All values are integer cents. No account, ledger, or payment API is involved.
 * A baseline must be supplied by an authorized, reconciled forecast provider.
 */
export interface MonthlyCashAssumption {
  incomeCents: number;
  spendingCents: number;
}

export interface ScenarioAdjustment {
  incomeDeltaCents?: number;
  spendingDeltaCents?: number;
}

export interface AdvisoryScenarioInput {
  startingBalanceCents: number;
  /** Consecutive forecast months, starting at month 1; not historic activity. */
  baseline: readonly MonthlyCashAssumption[];
  /** Optional per-month adjustments; missing months are unchanged. */
  adjustments?: readonly ScenarioAdjustment[];
}

export interface ScenarioPoint {
  month: number;
  baselineBalanceCents: number;
  scenarioBalanceCents: number;
  differenceCents: number;
  baselineIncomeCents: number;
  baselineSpendingCents: number;
  scenarioIncomeCents: number;
  scenarioSpendingCents: number;
}

const LIMIT = 1e12;

function money(value: number, field: string, allowNegative = false): number {
  if (
    !Number.isSafeInteger(value) ||
    Math.abs(value) > LIMIT ||
    (!allowNegative && value < 0)
  ) {
    throw new RangeError(`${field} must be valid integer cents.`);
  }
  return value;
}

export function compareAdvisoryScenario(input: AdvisoryScenarioInput) {
  const { baseline, adjustments = [] } = input;
  if (!Array.isArray(baseline) || baseline.length < 1 || baseline.length > 36) {
    throw new RangeError("Choose between 1 and 36 forecast months.");
  }
  if (!Array.isArray(adjustments) || adjustments.length > baseline.length) {
    throw new RangeError("Adjustments must fit within the forecast horizon.");
  }
  const startingBalanceCents = money(input.startingBalanceCents, "Starting balance", true);
  let baselineBalanceCents = startingBalanceCents;
  let scenarioBalanceCents = startingBalanceCents;
  const points: ScenarioPoint[] = [];

  for (let index = 0; index < baseline.length; index++) {
    const assumption = baseline[index];
    const adjustment = adjustments[index] ?? {};
    const baselineIncomeCents = money(assumption.incomeCents, "Baseline income");
    const baselineSpendingCents = money(assumption.spendingCents, "Baseline spending");
    const incomeDelta = money(adjustment.incomeDeltaCents ?? 0, "Income adjustment", true);
    const spendingDelta = money(adjustment.spendingDeltaCents ?? 0, "Spending adjustment", true);
    const scenarioIncomeCents = money(baselineIncomeCents + incomeDelta, "Scenario income");
    const scenarioSpendingCents = money(baselineSpendingCents + spendingDelta, "Scenario spending");
    baselineBalanceCents = money(
      baselineBalanceCents + baselineIncomeCents - baselineSpendingCents,
      "Projected baseline balance",
      true,
    );
    scenarioBalanceCents = money(
      scenarioBalanceCents + scenarioIncomeCents - scenarioSpendingCents,
      "Projected scenario balance",
      true,
    );
    points.push({
      month: index + 1,
      baselineBalanceCents,
      scenarioBalanceCents,
      differenceCents: money(scenarioBalanceCents - baselineBalanceCents, "Scenario difference", true),
      baselineIncomeCents,
      baselineSpendingCents,
      scenarioIncomeCents,
      scenarioSpendingCents,
    });
  }

  return {
    startingBalanceCents,
    horizonMonths: points.length,
    points,
    final: { ...points[points.length - 1] },
    baselineNegativeMonths: points.filter(p => p.baselineBalanceCents < 0).map(p => p.month),
    scenarioNegativeMonths: points.filter(p => p.scenarioBalanceCents < 0).map(p => p.month),
    hypothetical: true as const,
  };
}
