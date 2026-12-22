import { useEffect, useState } from "react";
import type { SpendingRule } from "../domain/overspending";

export interface Preferences {
  rules: Record<string, SpendingRule>;
  acknowledged: string[];
}
function load(key: string): Preferences {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "{}");
    const rules: Record<string, SpendingRule> = {};
    for (const [id, r] of Object.entries(raw.rules || {})) {
      const v = r as SpendingRule;
      if (
        [v.limit, v.reserve].every(
          (n) =>
            typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1e10,
        )
      )
        rules[id] = v;
    }
    return {
      rules,
      acknowledged: Array.isArray(raw.acknowledged)
        ? raw.acknowledged
            .filter((x: unknown) => typeof x === "string")
            .slice(-500)
        : [],
    };
  } catch {
    return { rules: {}, acknowledged: [] };
  }
}
// Rules remain browser-local and scoped to the account/workspace.
export function useSpendingPreferences(scope: string) {
  const key = `cashdiet:spending-alerts:v1:${scope}`;
  const [snapshot, setSnapshot] = useState(() => ({ key, prefs: load(key) }));
  useEffect(() => {
    const refresh = () => setSnapshot({ key, prefs: load(key) });
    const onStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) refresh();
    };
    refresh();
    window.addEventListener("cashdiet-spending-change", refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("cashdiet-spending-change", refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, [key]);
  const prefs = snapshot.key === key ? snapshot.prefs : load(key);
  function save(next: Preferences) {
    localStorage.setItem(key, JSON.stringify(next));
    setSnapshot({ key, prefs: next });
    window.dispatchEvent(new window.Event("cashdiet-spending-change"));
  }
  return { prefs, save };
}
