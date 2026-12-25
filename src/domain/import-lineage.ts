// Versioned metadata in the existing import_key column. This is per-transaction
// lineage, not an immutable audit log or a verified bank account identifier.
export const statementPrefix = "cashdiet.statement.v2:";
export type StatementLineage = {
  account: string;
  batch: string;
  record: number;
  fingerprint: string;
};
export function normalizeSourceAccount(value: string) {
  const label = value.trim().replace(/\s+/g, " ").toLowerCase();
  if (!label || label.length > 80 || /[\u0000-\u001f\u007f]/.test(label))
    throw new Error("Enter an account nickname (1–80 characters).");
  return label;
}
export function encodeStatementLineage(lineage: StatementLineage) {
  const value =
    statementPrefix +
    JSON.stringify([
      normalizeSourceAccount(lineage.account),
      lineage.batch,
      lineage.record,
      lineage.fingerprint,
    ]);
  if (value.length > 1500 || !readStatementLineage(value))
    throw new Error("Statement source metadata exceeds supported limits.");
  return value;
}
export function readStatementLineage(
  value?: string,
): StatementLineage | undefined {
  if (
    typeof value !== "string" ||
    !value.startsWith(statementPrefix) ||
    value.length > 1500
  )
    return;
  try {
    const a: unknown = JSON.parse(value.slice(statementPrefix.length));
    if (
      !Array.isArray(a) ||
      a.length !== 4 ||
      typeof a[0] !== "string" ||
      normalizeSourceAccount(a[0]) !== a[0] ||
      typeof a[1] !== "string" ||
      !/^[A-Za-z0-9-]{1,80}$/.test(a[1]) ||
      !Number.isInteger(a[2]) ||
      a[2] < 2 ||
      a[2] > 50001 ||
      typeof a[3] !== "string" ||
      !a[3]
    )
      return;
    return { account: a[0], batch: a[1], record: a[2], fingerprint: a[3] };
  } catch {
    return;
  }
}
