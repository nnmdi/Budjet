import { ASSISTANT_HISTORY_LIMIT } from "../src/domain/assistant-prompts";
import { recordedCommitments as baseline } from "../src/domain/commitments";
import {
  cents,
  dateOnly,
  nextDueDate,
  todayIn,
  type Ledger,
} from "../src/domain/ledger";
import { splitAssistantQuestions, type AssistantContext } from "./assistant";
import { formatLedgerDate } from "../src/utils";

type Action = "save" | "income" | "expense";
type Frequency =
  "once" | "Daily" | "Weekly" | "Bi-weekly" | "Monthly" | "Yearly" | "paycheck";
type Duration = { count: number; unit: "day" | "week" | "month" | "year" };
type Scenario = {
  action: Action;
  amounts: number[];
  frequency?: Frequency;
  start?: string;
  end?: string;
  // "For N months" is measured from the first occurrence, not today.
  duration?: Duration;
  scope?: string;
  startingCents?: number;
  problem?: string;
  // Only an amount-revision clarification can be retried against the
  // unchanged prior scenario. Other invalid scenarios require restatement.
  repairableAmountProblem?: boolean;
  problemChoices?: { label: string; question: string }[];
};
export type ScenarioResult = {
  kind: "clarification" | "projection";
  answer: string;
  choices?: { label: string; question: string }[];
  dateChoice?: { kind: "start" | "end"; min: string; max: string };
  projection?: {
    action: Action;
    separateSavings: boolean;
    asOf: string;
    through: string;
    firstOccurrence: string;
    scope: string;
    frequency: Frequency;
    occurrences: number;
    openingCents: number;
    scheduledIncomeCents: number;
    scheduledExpenseCents: number;
    recurringIncomeCents: number;
    recurringExpenseCents: number;
    matchedOccurrences: number;
    overdueBills: number;
    unassignedBills: number;
    baselineCents: number;
    goalCents: number | null;
    alternatives: {
      amountCents: number;
      changeCents: number;
      projectedCents: number;
    }[];
    assumptions: string[];
  };
};

const fmt = (n: number) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    n / 100,
  );
const months = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const monthPattern = months.join("|");
const datePattern =
  "(?:\\d{4}-\\d{2}-\\d{2}|tomorrow|today|(?:end of )?(?:" +
  monthPattern +
  ")(?: 20\\d{2})?)";
const maxDays = 730;
const addDays = (date: string, n: number) => {
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
function addMonths(date: string, n: number) {
  const d = new Date(date + "T12:00:00Z");
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
  ).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}
const durationWords = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];
const durationCount = "(?:[0-9]+|" + durationWords.join("|") + "|a|an)";
const durationPattern = "(" + durationCount + ")\\s+(day|week|month|year)s?";
const durationClause = new RegExp(
  "\\b(in|for|over)\\s+" + durationPattern + "\\b",
  "g",
);
const durationReply = new RegExp(
  "^(?:in|for|over)\\s+" + durationPattern + "[.!?]?$",
);
function parseDuration(count: string, unit: string): Duration {
  const n =
    count === "a" || count === "an"
      ? 1
      : /^\d+$/.test(count)
        ? Number(count)
        : durationWords.indexOf(count);
  if (!Number.isSafeInteger(n) || n < 1 || n > maxDays)
    throw new Error("Choose a positive time period within two years.");
  const maxCount = {
    day: maxDays,
    week: Math.floor(maxDays / 7),
    month: 24,
    year: 2,
  }[unit];
  if (!maxCount || n > maxCount)
    throw new Error("Choose a horizon within two years.");
  return { count: n, unit: unit as Duration["unit"] };
}
function durationEnd(from: string, duration: Duration): string {
  const { count, unit } = duration;
  return unit === "month" || unit === "year"
    ? addMonths(from, count * (unit === "year" ? 12 : 1))
    : addDays(from, count * (unit === "week" ? 7 : 1));
}
function parseDate(raw: string, day: string): string {
  const s = raw.trim().toLowerCase();
  if (s === "today") return day;
  if (s === "tomorrow") return addDays(day, 1);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return dateOnly(s);
  const m = s.match(
    new RegExp("^(end of )?(" + monthPattern + ")(?: (20\\d{2}))?$"),
  );
  if (!m) throw new Error("Use a date such as 2027-08-01.");
  const month = months.indexOf(m[2]) + 1;
  const make = (year: number) =>
    `${year}-${String(month).padStart(2, "0")}-${m[1] ? new Date(Date.UTC(year, month, 0)).getUTCDate() : "01"}`;
  let result = make(m[3] ? Number(m[3]) : Number(day.slice(0, 4)));
  if (!m[3] && result < day) result = make(Number(day.slice(0, 4)) + 1);
  return result;
}
function findFrequency(q: string): Frequency | undefined {
  if (
    /\b(?:twice a month|semi[- ]?monthly|every (?:other|2|two) weeks?|every 14 days|bi[- ]?weekly|fortnightly)\b/.test(
      q,
    )
  ) {
    // Twice monthly is not equivalent to every 14 days; do not guess.
    if (/\b(?:twice a month|semi[- ]?monthly)\b/.test(q))
      throw new Error(
        "Twice-monthly pay needs two exact payday dates; use a weekly, biweekly or monthly scenario for now.",
      );
    return "Bi-weekly";
  }
  if (/\b(?:(?:every|each) (?:week|7 days)|weekly|per week|a week)\b/.test(q))
    return "Weekly";
  if (/\b(?:(?:every|each) month|monthly|per month|a month)\b/.test(q))
    return "Monthly";
  if (/\b(?:(?:every|each) day|daily|per day|a day)\b/.test(q)) return "Daily";
  if (/\b(?:(?:every|each) year|yearly|annually|per year|a year)\b/.test(q))
    return "Yearly";
  if (/\b(?:every|each|per|a)\s+pay(?:check|day)\b/.test(q)) return "paycheck";
  if (/\b(?:one[- ]time|once)\b/.test(q)) return "once";
  return undefined;
}
function actionOf(q: string): Action | undefined {
  const matches: Action[] = [];
  if (/\b(?:save|saving|put aside|set aside|contribute)\b/.test(q))
    matches.push("save");
  if (/\b(?:earn|receive|deposit|income of|get paid)\b/.test(q))
    matches.push("income");
  if (/\b(?:spend|pay|buy|purchase|expense of|afford)\b/.test(q))
    matches.push("expense");
  return matches.length === 1 ? matches[0] : undefined;
}
const moneyPattern = /\$\s*\d[\d,.]*|\b\d[\d,.]*\s+dollars?\b/gi;
function amountsOf(q: string) {
  return [...q.matchAll(moneyPattern)].map((m) => {
    const n = m[0]
      .replace(/^\$\s*/, "")
      .replace(/\s+dollars?$/i, "")
      .replace(/[.,]$/, "");
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(n))
      throw new Error("Use a dollar amount with at most two decimal places.");
    return cents(Number(n.replaceAll(",", "")));
  });
}
// Recognize complete, explicit edit commands before the new-scenario parser.
// The old amount identifies an existing alternative; it is never treated as
// a second new contribution. Preserve the other option, dates and scope.
const editMoney =
  "(?:\\$\\s*)?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d{1,2})?(?:\\s+dollars?)?";
const editPrefix = "(?:(?:what if(?: i| we| you)?|please)\\s+)?";
const editTail = "(?:\\s+instead)?[.?!]?$";
const explicitAmountEdit = new RegExp(
  "^" +
    editPrefix +
    "(?:increase|decrease|reduce|raise|lower|change|adjust|update|switch)\\s+(?:the\\s+)?(" +
    editMoney +
    ")(?:\\s+(?:amount|option|contribution|payment))?\\s+to\\s+(" +
    editMoney +
    ")" +
    editTail,
);
const replaceAmountEdit = new RegExp(
  "^" +
    editPrefix +
    "replace\\s+(?:the\\s+)?(" +
    editMoney +
    ")(?:\\s+(?:amount|option|contribution|payment))?\\s+with\\s+(" +
    editMoney +
    ")" +
    editTail,
);
const comparisonReply = new RegExp(
  "^(?:compare\\s+)?(" +
    editMoney +
    ")\\s+(?:vs\\.?|versus|or)\\s+(" +
    editMoney +
    ")[.?!]?$",
);
const implicitAmountEdit = new RegExp(
  "^" +
    editPrefix +
    "(?:(?:increase|decrease|reduce|raise|lower|change|adjust|update)\\s+(?:(?:it|that|the amount)\\s+)?to\\s+|make\\s+(?:it|that)\\s+|what about\\s+|instead\\s+)?(" +
    editMoney +
    ")" +
    editTail,
);
const startDateEdit = new RegExp(
  "^" +
    editPrefix +
    "(?:start(?:ing)?\\s+(?:saving|contributing|paying|receiving)\\s+(?:in |on )?|(?:move|change)\\s+(?:the |my )?(?:start date|first contribution|first payment|first deposit)\\s+to\\s+)(" +
    datePattern +
    ")" +
    editTail,
);

const endDateEdit = new RegExp(
  "^" +
    editPrefix +
    "(?:(?:extend|shorten|move|change|adjust|update)\\s+(?:(?:it|that|(?:the |my )?(?:deadline|end date|goal date|projection|horizon))\\s+)?(?:to|until|through)\\s+|(?:end|finish)\\s+(?:in |on )?)(" +
    datePattern +
    ")" +
    editTail,
);

const durationEdit = new RegExp(
  "^" +
    editPrefix +
    "(?:extend|shorten|change|adjust|update|make)\\s+(?:(?:it|that|(?:the |my )?(?:duration|horizon|projection|time period))\\s+)?(?:to\\s+|for\\s+)?" +
    durationPattern +
    editTail,
);

function editAmount(
  q: string,
  prior: Scenario | undefined,
): Scenario | undefined {
  if (!prior || (prior.problem && !prior.repairableAmountProblem))
    return undefined;
  const explicit = q.match(explicitAmountEdit) ?? q.match(replaceAmountEdit);
  const pair = q.match(comparisonReply);
  const implicit = q.match(implicitAmountEdit);
  if (!explicit && !pair && !implicit) return undefined;
  // An existing budget with a numeric name remains selectable by quoting it
  // or prefixing "use". Bare numbers here are explicit dollar replies.
  const clean: Scenario = {
    ...prior,
    amounts: [...prior.amounts],
    problem: undefined,
    repairableAmountProblem: undefined,
    problemChoices: undefined,
  };
  const need = (
    problem: string,
    problemChoices?: Scenario["problemChoices"],
  ): Scenario => ({
    ...clean,
    problem,
    repairableAmountProblem: true,
    problemChoices,
  });
  const parseMoney = (value: string) => {
    const n = cents(Number(value.replace(/\$|,|\s+dollars?$/g, "").trim()));
    if (n <= 0) throw new Error("Choose a positive dollar amount.");
    return n;
  };
  try {
    if (explicit) {
      const old = parseMoney(explicit[1]);
      const next = parseMoney(explicit[2]);
      const matches = clean.amounts.filter((a) => a === old).length;
      if (old !== next && clean.amounts.includes(next))
        return need(
          "That amount is already one of the options. Choose a different amount or enter a new comparison.",
        );
      if (matches !== 1) {
        return need(
          clean.amounts.length
            ? `I can't identify one ${fmt(old)} option in the current scenario. Which amount do you want to change?`
            : "There is no contribution amount yet. What amount should I use?",
          [...new Set(clean.amounts)]
            .filter(
              (a) =>
                clean.amounts.filter((b) => b === a).length === 1 && a !== next,
            )
            .map((a) => ({
              label: `Change ${fmt(a)} to ${fmt(next)}`,
              question: `change ${fmt(a)} to ${fmt(next)}`,
            })),
        );
      }
      clean.amounts = clean.amounts.map((a) => (a === old ? next : a));
    } else if (pair) {
      const next = [parseMoney(pair[1]), parseMoney(pair[2])];
      if (next[0] === next[1])
        return need("Choose two different amounts to compare.");
      clean.amounts = next;
    } else {
      const next = parseMoney(implicit![1]);
      if (clean.amounts.length > 1) {
        if (clean.amounts.includes(next))
          return need(
            "That amount is already one of the options. Choose a different amount, or enter a new comparison.",
          );
        // A bare replacement must not silently discard or change an option.
        return need(
          `Which amount should I change to ${fmt(next)}?`,
          [...new Set(clean.amounts)]
            .filter(
              (a) =>
                a !== next && clean.amounts.filter((b) => b === a).length === 1,
            )
            .map((a) => ({
              label: `Change ${fmt(a)} to ${fmt(next)}`,
              question: `change ${fmt(a)} to ${fmt(next)}`,
            })),
        );
      }
      clean.amounts = [next];
    }
    return clean;
  } catch (e) {
    return need((e as Error).message);
  }
}

function build(
  qRaw: string,
  prior: Scenario | undefined,
  ledger: Ledger,
  day: string,
): Scenario | undefined {
  if (splitAssistantQuestions(qRaw)) return undefined;
  const q = qRaw.toLowerCase().trim();
  const amountRevision = editAmount(q, prior);
  if (amountRevision) return amountRevision;
  const durationRevision = prior && !prior.problem && q.match(durationEdit);
  if (durationRevision) {
    try {
      return {
        ...prior!,
        end: undefined,
        duration: parseDuration(durationRevision[1], durationRevision[2]),
      };
    } catch (e) {
      return { ...prior!, problem: (e as Error).message };
    }
  }
  const endRevision = prior && !prior.problem && q.match(endDateEdit);
  if (endRevision) {
    try {
      return {
        ...prior!,
        end: parseDate(endRevision[1], day),
        duration: undefined,
      };
    } catch (e) {
      return { ...prior!, problem: (e as Error).message };
    }
  }
  const startRevision = prior && !prior.problem && q.match(startDateEdit);
  if (startRevision) {
    try {
      const expected = /\b(?:saving|contributing|first contribution)\b/.test(q)
        ? "save"
        : /\b(?:paying|first payment)\b/.test(q)
          ? "expense"
          : /\b(?:receiving|first deposit)\b/.test(q)
            ? "income"
            : undefined;
      if (expected && expected !== prior!.action)
        return {
          ...prior!,
          problem: "Please restate the full scenario when changing the action.",
        };
      return { ...prior!, start: parseDate(startRevision[1], day) };
    } catch (e) {
      return { ...prior!, problem: (e as Error).message };
    }
  }
  if (prior && /^(?:recurring|repeating)[.!]?$/.test(q)) {
    if (prior.problem) return prior;
    return prior.frequency === "once"
      ? { ...prior, frequency: undefined }
      : prior;
  }
  // A fresh financial question may begin with "and" or "also"; it is
  // not a request to revise the previous calculation.
  if (
    /^(?:(?:and|also)\s+)?(?:how much (?:money |cash )?(?:do|did|have|has) (?:i|we)\b|where (?:am i|did i)\b|which budgets?\b|what (?:is|are) my\b|am i spending\b)/.test(
      q,
    )
  )
    return undefined;
  const action = actionOf(q);
  const hasMoney = /\$\s*\d|\b\d[\d,.]*\s+dollars?\b/.test(q);
  const starts = Boolean(
    action &&
    !(prior && /\b(?:instead|change it|make it)\b/.test(q)) &&
    (hasMoney ||
      /\b(?:if i|what if|can i afford|could i|how much would|how much will)\b/.test(
        q,
      )),
  );
  const ambiguous =
    hasMoney &&
    !action &&
    /\b(?:if i|what if|compare|can i|could i|project|forecast)\b/.test(q);
  const follow = Boolean(
    prior &&
    (Object.keys(ledger.budgets).some(
      (n) => n.toLowerCase() === q.replace(/^["“]|["”]$/g, ""),
    ) ||
      durationReply.test(q) ||
      /^(?:what (?:about|if)|and\b|instead\b|actually\b|make it\b|change\b|\$|\d+ dollars?|bi[- ]?weekly\b|weekly\b|monthly\b|daily\b|yearly\b|once\b|every\b|starting\b|start\b|next pay(?:day|check)\b|my next pay(?:day|check)\b|i (?:get paid|am paid)\b|by\b|until\b|(?:in|for|over)\s+\d|from\b|use\b|zero\b|new savings\b|today\b|tomorrow\b|\d{4}-\d{2}-\d{2}\b)/.test(
        q,
      )),
  );
  if (!starts && !follow && !ambiguous) return undefined;
  // Complete new scenarios replace the old one. Fragmentary changes inherit only the latest active scenario.
  const s: Scenario = starts
    ? { action: action!, amounts: [] }
    : follow
      ? { ...prior!, amounts: [...prior!.amounts], problem: undefined }
      : { action: "expense", amounts: [] };
  if (prior?.repairableAmountProblem && !starts && follow) return prior;
  if (prior?.problem && !starts && follow)
    return {
      ...s,
      problem:
        "Please restate the full scenario with one action, amount, frequency and dates.",
    };
  if (follow && action && action !== s.action && hasMoney)
    return {
      ...s,
      problem: "Please restate the full scenario when changing the action.",
    };
  if (ambiguous && !follow)
    return {
      ...s,
      problem:
        "Could you specify one action: save, earn, or spend a dollar amount? Complex combined scenarios are not calculated yet.",
    };
  try {
    if (/\$\s*\d[\d,.]*\s*(?:k|million|thousand|billion)\b/i.test(q))
      throw new Error(
        "Please write the full dollar amount, not an abbreviation.",
      );
    if (
      /\b(?:interest|inflation|investment|invest|stocks?|crypto|tax(?:es)?|loan|mortgage|apr|apy|percentage|percent|double|half|twice a week|twice a month|semi[- ]?monthly|except|unless)\b|\d\s*%|\$\s*-|[-−]\s*\$/.test(
        q,
      )
    )
      throw new Error(
        "This calculation supports fixed dollar amounts and dates, not interest, tax, percentage, lending or conditional changes. Restate the scenario using a fixed amount.",
      );
    // A mixed action is not silently interpreted as a single action.
    if (
      !action &&
      starts === false &&
      /\b(?:save|saving|earn|receive|spend|buy|pay|afford|deposit)\b/.test(q) &&
      hasMoney &&
      !/\b(?:paycheck|payday)\b/.test(q)
    )
      throw new Error("Please ask about one action at a time.");
    const starting = q.match(
      /\b(?:start(?:ing)? (?:with|from|at)|(?:initial|opening|starting) balance (?:of|is))\s*(\$\s*\d[\d,.]*|\d[\d,.]*\s+dollars?)/,
    );
    let recognized = Boolean(starting);
    if (starting) {
      if (s.action !== "save")
        throw new Error(
          "A custom starting balance is only supported for a separate savings scenario.",
        );
      s.startingCents = amountsOf(starting[1])[0];
      s.scope = undefined;
    }
    let rest = starting ? q.replace(starting[0], "") : q;
    if (
      starting &&
      /\b(?:start(?:ing)? (?:with|from|at)|(?:initial|opening|starting) balance (?:of|is))\s*(?:\$|\d|zero|scratch)/.test(
        rest,
      )
    )
      throw new Error("Choose just one starting balance.");
    const zeroStart =
      /\b(?:start(?:ing)? from (?:zero|scratch)|zero balance)\b|^zero[.!]?$/.test(
        rest,
      );
    if (zeroStart && starting && s.startingCents !== 0)
      throw new Error("Choose just one starting balance.");
    if (zeroStart || (!starting && /\bnew savings\b/.test(rest))) {
      if (s.action !== "save")
        throw new Error(
          "Starting from zero is only supported for savings scenarios.",
        );
      recognized = true;
      s.startingCents = 0;
      s.scope = undefined;
    }
    const durations = [...rest.matchAll(durationClause)];
    if (durations.length > 1)
      throw new Error("Choose one projection time period.");
    const duration = durations[0];
    // Duration clauses are not recurrence or category references ("for a month"
    // describes the horizon, not monthly payments).
    const withoutDuration = duration ? rest.replace(duration[0], "") : rest;
    // A quick reply such as "weekly" must not silently select a budget
    // with the same name. Users can explicitly name a budget with "use".
    const controlReply =
      follow &&
      (durationReply.test(q) ||
        /^(?:once|weekly|biweekly|monthly|daily|yearly|starting (?:today|tomorrow|\d{4}-\d{2}-\d{2})|by \d{4}-\d{2}-\d{2})$/.test(
          q,
        ));
    const names = (
      controlReply || (starting && !rest.trim())
        ? []
        : Object.keys(ledger.budgets)
    ).filter((name) => {
      const escaped = name
        .toLowerCase()
        .replace(/[.*+?^$${}()|[\]\\]/g, "\\$&");
      return (
        (follow && q.replace(/^["“]|["”]$/g, "") === name.toLowerCase()) ||
        new RegExp(
          '(?:\\b(?:into|from|in|use|for|budget)\\s+(?:my\\s+)?|["“])' +
            escaped +
            '(?=$|[\\s"”.,!?])',
        ).test(withoutDuration)
      );
    });
    if (names.length > 1) throw new Error("Please choose one budget.");
    if (names.length === 1) {
      if (starting)
        throw new Error(
          "Choose either an existing budget or a custom starting balance.",
        );
      recognized = true;
      s.scope = names[0];
      s.startingCents = undefined;
    }
    // Don't treat money inside the starting-balance clause as an alternative.
    const amounts = amountsOf(rest);
    if (amounts.length) {
      if (
        amounts.length > 2 ||
        (amounts.length === 2 && !/\b(?:vs\.?|versus|compare|or)\b/.test(rest))
      )
        throw new Error(
          "Use one dollar amount, or compare two amounts with “vs”.",
        );
      if (amounts.some((n) => n <= 0))
        throw new Error("Enter a positive scenario amount.");
      if (amounts.length === 2 && amounts[0] === amounts[1])
        throw new Error("Choose two different amounts to compare.");
      if (
        follow &&
        !starts &&
        prior!.amounts.length > 1 &&
        amounts.length === 1
      ) {
        // Mixed phrasing may contain other changes; don't discard an option
        // or implicitly apply those changes. Resolve the amount edit first.
        const revision = editAmount(fmt(amounts[0]), prior)!;
        if (revision.problem)
          return {
            ...revision,
            problem: revision.problem + " Other settings are unchanged.",
          };
        return revision;
      }
      recognized = true;
      s.amounts = amounts;
    }
    if (
      /\bevery\s+\d+\s+(?:days?|weeks?|months?|years?)\b/.test(rest) &&
      !/\bevery (?:2 weeks?|7 days|14 days)\b/.test(rest)
    )
      throw new Error("Use daily, weekly, biweekly, monthly or yearly.");
    const frequency = findFrequency(withoutDuration);
    if (frequency) {
      s.frequency = frequency;
      recognized = true;
    }
    const startMatch = rest.match(
      new RegExp(
        "\\b(?:starting(?: on)?|start(?: on)?|next pay(?:day|check)(?: is| on)?|first pay(?:day|check)(?: is| on)?)\\s+(" +
          datePattern +
          ")\\b",
      ),
    );
    if (new RegExp("\\b(?:" + monthPattern + ")\\s+\\d{1,2}\\b").test(rest))
      throw new Error("For a specific day of a month, use YYYY-MM-DD.");
    if (startMatch) {
      s.start = parseDate(startMatch[1], day);
      recognized = true;
      rest = rest.replace(startMatch[0], "");
    }
    if (
      /\b(?:starting|first payday|next payday)\b/.test(rest) &&
      !startMatch &&
      !/\b(?:starting with|start(?:ing)? from)\b/.test(rest)
    )
      throw new Error("Please provide the first occurrence as YYYY-MM-DD.");
    const endMatch = rest.match(
      new RegExp("\\b(?:by|until|through)\\s+(" + datePattern + ")\\b"),
    );
    if (endMatch) {
      if (duration)
        throw new Error("Choose an end date or a time period, not both.");
      s.end = parseDate(endMatch[1], day);
      s.duration = undefined;
      recognized = true;
      const left = rest.replace(endMatch[0], "");
      if (
        new RegExp(
          "\\b(?:by|until|through)\\s+" + datePattern + "|\\d{4}-\\d{2}-\\d{2}",
        ).test(left)
      )
        throw new Error("Choose one projection end date.");
    } else if (follow && new RegExp("^" + datePattern + "[.!]?$").test(rest)) {
      const d = parseDate(rest.replace(/[.!]$/, ""), day);
      recognized = true;
      if (!s.start && s.frequency && s.frequency !== "once") s.start = d;
      else {
        s.end = d;
        s.duration = undefined;
      }
    } else {
      if (duration) {
        recognized = true;
        const parsed = parseDuration(duration[2], duration[3]);
        if (duration[1] === "in") {
          s.end = durationEnd(day, parsed);
          s.duration = undefined;
        } else {
          s.duration = parsed;
          s.end = undefined;
        }
      } else if (/\bnext week\b/.test(rest)) {
        recognized = true;
        s.end = addDays(day, 7);
        s.duration = undefined;
      } else if (/\bnext month\b/.test(rest)) {
        recognized = true;
        s.end = addMonths(day, 1);
        s.duration = undefined;
      } else if (/\btomorrow\b/.test(rest)) {
        recognized = true;
        s.end = addDays(day, 1);
        s.duration = undefined;
      } else {
        const onDate = rest.match(
          new RegExp("\\bon\\s+(" + datePattern + ")\\b"),
        );
        if (onDate) {
          recognized = true;
          const d = parseDate(onDate[1], day);
          if (s.frequency && s.frequency !== "once") s.start = d;
          else {
            s.end = d;
            s.duration = undefined;
          }
        } else if (/\d{4}-\d{2}-\d{2}/.test(rest))
          throw new Error(
            "Use “by YYYY-MM-DD” for the horizon or “starting YYYY-MM-DD” for the first occurrence.",
          );
      }
    }
    if (
      !duration &&
      /\b(?:in|for|over)\s+(?:[\d.]+|[a-z]+(?:[- ][a-z]+)?)\s+(?:days?|weeks?|months?|years?)\b/.test(
        rest,
      )
    )
      throw new Error("Use a whole number of days, weeks, months or years.");
    // Explicit, unsupported dates must not quietly become today's expense.
    if (/\b(?:by|until|through)\b/.test(rest) && !endMatch)
      throw new Error(
        "Please specify the projection date as YYYY-MM-DD or a month name.",
      );
    if (/\b(?:every|each|per)\b/.test(rest) && !frequency && !follow)
      throw new Error("Choose daily, weekly, biweekly, monthly or yearly.");
    if (
      /\b(?:next|this)\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|weekend)\b/.test(
        rest,
      )
    )
      throw new Error(
        "Please specify that date in YYYY-MM-DD or give the number of days, weeks, or months.",
      );
    if (!s.frequency && s.action !== "save" && !s.duration)
      s.frequency = "once";
    // An unknown budget reference must not silently use all budgets.
    if (
      !names.length &&
      /\b(?:into|from|use)\s+(?:my\s+)?(?:budget\s+|["“])|\b(?:into|from)\s+(?!(?:now|zero|scratch|today|tomorrow|my paycheck)\b)[a-z]/.test(
        withoutDuration,
      )
    )
      throw new Error(
        "I could not match that budget. Use an existing budget name in quotes.",
      );
    if (follow && !starts && !recognized) {
      // An unrecognized hypothetical must not just repeat a stale projection.
      if (
        /\b(?:what if|instead|change|actually|make it|start|extend|shorten)\b/.test(
          q,
        )
      )
        return {
          ...prior!,
          problem:
            "I didn't recognize that change. Tell me the new amount, frequency, first date or end date.",
        };
      return undefined;
    }
    return s;
  } catch (e) {
    return { ...s, problem: (e as Error).message };
  }
}

// Separate forward-looking question for recorded commitments, without
// inventing a proposed expense or asking the user to specify an amount.
export function upcomingCashflowAnswer(
  question: string,
  ledger: Ledger,
  now = new Date(),
): string | undefined {
  if (
    !/\bnext 30 days\b/i.test(question) ||
    !/\bbills?\b/i.test(question) ||
    !/\b(?:coming|due|upcoming|income|cash flow)\b/i.test(question)
  )
    return undefined;
  const day = todayIn(ledger.timeZone, now);
  const end = addDays(day, 30);
  try {
    const f = baseline(ledger, day, end);
    const balance = Object.values(ledger.budgets).reduce(
      (total, b) => total + cents(b.balance),
      0,
    );
    if (
      !Number.isSafeInteger(
        Math.abs(balance) +
          f.scheduledIncomeCents +
          f.scheduledExpenseCents +
          f.recurringIncomeCents +
          f.recurringExpenseCents,
      )
    )
      throw new Error("Outlook exceeds safe calculation limits.");
    const income = f.scheduledIncomeCents + f.recurringIncomeCents;
    const expenses = f.scheduledExpenseCents + f.recurringExpenseCents;
    const ending = balance + income - expenses;
    return [
      `By ${formatLedgerDate(end)}, you could have ${fmt(ending)} left.`,
      `Expected money in: ${fmt(income)}. Expected money out: ${fmt(expenses)}. This includes repeating bills and income you have recorded.`,
      `Scheduled transactions: ${fmt(f.scheduledIncomeCents)} income and ${fmt(f.scheduledExpenseCents)} expenses. Additional recurring items: ${fmt(f.recurringIncomeCents)} income and ${fmt(f.recurringExpenseCents)} expenses.`,
      ...(f.matchedOccurrences
        ? [
            `I counted ${f.matchedOccurrences} possible duplicate bill(s) only once because their date, budget, type and amount match a scheduled transaction.`,
          ]
        : []),
      ...(f.overdueBills
        ? [
            `${f.overdueBills} overdue repeating bill or income item(s), including future repeats, are left out until you update their due dates.`,
          ]
        : []),
      "This assumes the amounts and dates stay the same. It leaves out anything you have not recorded, and some bills may still overlap. This is an estimate, not a guarantee.",
    ].join("\n");
  } catch {
    return "The recorded 30-day outlook could not be calculated safely. Review scheduled transactions and recurring bills directly.";
  }
}

const clarify = (
  answer: string,
  extras: Pick<ScenarioResult, "choices" | "dateChoice"> = {},
): ScenarioResult => ({ kind: "clarification", answer, ...extras });

// Read-only, deterministic, integer-cent calculations. History is replayed as user input,
// never as financial facts. Current financial facts come exclusively from the fresh ledger.
export function scenarioAnswer(
  question: string,
  history: string[],
  ledger: Ledger,
  now = new Date(),
): ScenarioResult | undefined {
  const day = todayIn(ledger.timeZone, now);
  let s: Scenario | undefined;
  for (const q of [...history.slice(-ASSISTANT_HISTORY_LIMIT), question])
    s = build(q, s, ledger, day);
  if (!s) return undefined;
  if (s.problem) return clarify(s.problem, { choices: s.problemChoices });
  if (!s.amounts.length)
    return clarify("How many dollars should I use for the scenario?");
  if (!s.frequency || s.frequency === "paycheck")
    return clarify(
      s.frequency === "paycheck"
        ? "How often do you get paid? I'll ask for your next payday once we know."
        : "How often will this happen?",
      {
        choices: [
          ...(s.frequency === "paycheck"
            ? []
            : [{ label: "Just once", question: "once" }]),
          { label: "Every week", question: "weekly" },
          { label: "Every 2 weeks", question: "biweekly" },
          { label: "Every month", question: "monthly" },
          ...(s.frequency === "paycheck"
            ? []
            : [
                { label: "Every day", question: "daily" },
                { label: "Every year", question: "yearly" },
              ]),
        ],
      },
    );
  if (s.action === "save" && s.startingCents === undefined && !s.scope)
    return clarify(
      "Are you starting a new savings goal, or adding to an existing budget? Tell me the budget name or say how much you're starting with (for example, “starting with $0”).",
      { choices: [{ label: "Start from $0", question: "starting with $0" }] },
    );
  if (s.duration && (s.start || s.frequency === "once")) {
    // A one-time action within a duration occurs at its start.
    s.start ??= day;
    s.end = durationEnd(s.start, s.duration);
  }
  if (!s.end && !s.duration && s.frequency !== "once")
    return clarify(
      "When would you like to know your balance? Choose a date or a time period.",
      {
        choices: [
          { label: "In 1 month", question: "in 1 month" },
          { label: "In 3 months", question: "in 3 months" },
          { label: "In 6 months", question: "in 6 months" },
        ],
        dateChoice: { kind: "end", min: day, max: addDays(day, maxDays) },
      },
    );
  if (s.end && (s.end < day || s.end > addDays(day, maxDays)))
    return clarify("Choose an end date between today and two years from now.", {
      dateChoice: { kind: "end", min: day, max: addDays(day, maxDays) },
    });
  if (s.frequency !== "once" && !s.start) {
    let latestFirst = s.end ?? addDays(day, maxDays);
    if (s.duration) {
      // Binary search the latest first occurrence whose inclusive horizon
      // stays within two years of the current workspace date.
      let lo = 0,
        hi = maxDays;
      const max = addDays(day, maxDays);
      if (durationEnd(day, s.duration) > max)
        return clarify("Choose a time period within two years from today.", {
          dateChoice: { kind: "end", min: day, max },
        });
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (durationEnd(addDays(day, mid), s.duration) <= max) lo = mid;
        else hi = mid - 1;
      }
      latestFirst = addDays(day, lo);
    }
    return clarify(
      s.action === "save"
        ? "When will you make your first contribution?"
        : s.action === "income"
          ? "When will you first receive the money?"
          : "When will you make the first payment?",
      {
        choices: [
          { label: "Today", question: "starting today" },
          ...(addDays(day, 1) <= latestFirst
            ? [{ label: "Tomorrow", question: "starting tomorrow" }]
            : []),
        ],
        dateChoice: { kind: "start", min: day, max: latestFirst },
      },
    );
  }
  const end = s.end ?? s.start ?? day;
  const first = s.start ?? end;
  if (first > end && first <= addDays(day, maxDays))
    return clarify(
      "Your first payment or contribution is after the end date. Choose a later end date or change the first date.",
      { dateChoice: { kind: "end", min: first, max: addDays(day, maxDays) } },
    );
  if (end < day || end > addDays(day, maxDays) || first < day || first > end)
    return clarify(
      "Choose a first occurrence on or after today and a projection date on or after that, within two years.",
    );
  try {
    let occurrences = 1;
    if (s.frequency !== "once") {
      occurrences = 0;
      let next = first;
      while (next <= end) {
        occurrences++;
        next = nextDueDate(next, s.frequency, first);
      }
    }
    const separate = s.startingCents !== undefined;
    const openingCents = separate
      ? s.startingCents!
      : s.scope
        ? cents(ledger.budgets[s.scope].balance)
        : Object.values(ledger.budgets).reduce(
            (n, b) => n + cents(b.balance),
            0,
          );
    const flow = separate
      ? {
          scheduledIncomeCents: 0,
          scheduledExpenseCents: 0,
          recurringIncomeCents: 0,
          recurringExpenseCents: 0,
          matchedOccurrences: 0,
          overdueBills: 0,
          unassignedBills: 0,
        }
      : baseline(ledger, day, end, s.scope);
    if (
      !Number.isSafeInteger(
        Math.abs(openingCents) +
          flow.scheduledIncomeCents +
          flow.scheduledExpenseCents +
          flow.recurringIncomeCents +
          flow.recurringExpenseCents +
          Math.max(...s.amounts) * occurrences,
      )
    )
      throw new Error("The projection exceeds safe calculation limits.");
    const baselineCents =
      openingCents +
      flow.scheduledIncomeCents -
      flow.scheduledExpenseCents +
      flow.recurringIncomeCents -
      flow.recurringExpenseCents;
    const goal = s.scope ? ledger.budgets[s.scope].targetBalance : undefined;
    const goalCents = goal === undefined ? null : cents(goal);
    const alternatives = s.amounts.map((amountCents) => {
      const changeCents =
        amountCents * occurrences * (s.action === "expense" ? -1 : 1);
      return {
        amountCents,
        changeCents,
        projectedCents: baselineCents + changeCents,
      };
    });
    if (
      ![
        openingCents,
        baselineCents,
        ...Object.values(flow),
        ...alternatives.flatMap((a) => [a.changeCents, a.projectedCents]),
      ].every(Number.isSafeInteger)
    )
      throw new Error("The projection exceeds safe calculation limits.");
    const scope = separate
      ? "Separate savings scenario"
      : (s.scope ?? "All budgets");
    const assumptions = [
      "Conditional projection, not a guaranteed forecast. No interest, taxes, inflation, unrecorded income or spending are inferred.",
      "The end date is inclusive; a month without a day means its first day unless you say “end of”.",
      ...(s.duration
        ? ["The requested duration runs from the first occurrence."]
        : []),
      separate
        ? "Separate savings contributions only; no existing ledger income or bills included."
        : "Includes future dated transactions and recorded recurring bills due through the end date; assumes each happens and bills are not already paid. Recorded bill amounts and due dates may change.",
    ];
    if (s.action === "expense")
      assumptions.push(
        "A nonnegative ending balance alone does not establish affordability; check the timing of cash flows and essential costs.",
      );
    if (s.action === "save")
      assumptions.push(
        "Savings contributions represent transfers into the goal, not new total wealth. Funding from other budgets or income is not assumed available.",
      );
    if (!separate)
      assumptions.push(
        "Same date, budget, direction and amount are treated as a possible scheduled bill duplicate once, not counted twice. Different or unassigned overlaps may still exist.",
      );
    if (flow.overdueBills)
      assumptions.push(
        `${flow.overdueBills} overdue recurring item(s) and their future repeats excluded until their due dates are resolved.`,
      );
    if (flow.unassignedBills)
      assumptions.push(
        `${flow.unassignedBills} unassigned recurring item(s) excluded from the selected budget.`,
      );
    const projection = {
      action: s.action,
      separateSavings: separate,
      asOf: day,
      through: end,
      firstOccurrence: first,
      scope,
      frequency: s.frequency,
      occurrences,
      openingCents,
      ...flow,
      baselineCents,
      goalCents,
      alternatives,
      assumptions,
    };
    const answer = [
      `${scope} · through ${formatLedgerDate(end)}`,
      `Starting balance: ${fmt(openingCents)}. Balance if you make no change: ${fmt(baselineCents)}.`,
      `Number of planned changes: ${occurrences}; first on ${formatLedgerDate(first)}.`,
      ...alternatives.map(
        (a) =>
          `${s.action === "save" ? "Saving" : s.action === "income" ? "Receiving" : "Spending"} ${fmt(a.amountCents)} each time changes the balance by ${fmt(a.changeCents)} → projected ${fmt(a.projectedCents)}.` +
          (goalCents !== null
            ? ` Still needed to reach your goal: ${fmt(Math.max(0, goalCents - a.projectedCents))}.`
            : "") +
          (a.projectedCents < 0
            ? " This scenario has a projected shortfall."
            : ""),
      ),
      ...(alternatives.length === 2
        ? [
            `Difference between the alternatives: ${fmt(Math.abs(alternatives[1].projectedCents - alternatives[0].projectedCents))}.`,
          ]
        : []),
      ...(!separate
        ? [
            `Recorded future income: ${fmt(flow.scheduledIncomeCents + flow.recurringIncomeCents)}; recorded future expenses: ${fmt(flow.scheduledExpenseCents + flow.recurringExpenseCents)}.`,
          ]
        : []),
      "Assumptions: " + assumptions.join(" "),
    ].join("\n");
    return { kind: "projection", answer, projection };
  } catch {
    return clarify(
      "The scenario could not be calculated safely. Try a shorter horizon or simpler amount.",
    );
  }
}

export function recommendationAnswer(
  question: string,
  f: AssistantContext,
): string | undefined {
  if (
    !/\b(?:recommend|recommendation|suggest|advice|improve|reduce|cut back|spending habits|what should i do|manage my money|save more)\b/i.test(
      question,
    )
  )
    return undefined;
  const lines: string[] = [];
  const top = [...f.budgets]
    .filter((b) => b.spentCents > 0)
    .sort((a, b) => b.spentCents - a.spentCents)[0];
  if (top && f.spendingCents > 0) {
    const share = Math.round((top.spentCents / f.spendingCents) * 100);
    lines.push(
      `Start with ${top.name}: you recorded ${fmt(top.spentCents)} there this month (${share}% of spending). It is your biggest spending category, but some of those costs may be essential.`,
    );
  } else
    lines.push(
      "You haven’t recorded any spending this month. Add your expenses first so I can spot patterns.",
    );
  if (f.netCents < 0)
    lines.push(
      `You have spent ${fmt(-f.netCents)} more than you earned this month. Check upcoming bills before saving extra money. Your starting balance is not income.`,
    );
  else if (f.netCents > 0)
    lines.push(
      `You have earned ${fmt(f.netCents)} more than you spent this month. Check upcoming bills before deciding what to save.`,
    );
  const goals = f.budgets
    .filter((b) => b.goalCents !== null && b.goalCents > b.balanceCents)
    .sort(
      (a, b) => a.goalCents! - a.balanceCents - (b.goalCents! - b.balanceCents),
    );
  if (goals.length)
    lines.push(
      `${goals[0].name} needs another ${fmt(goals[0].goalCents! - goals[0].balanceCents)} to reach your goal.`,
    );
  lines.push(
    "I only know what you have recorded. Would you like to focus on saving more or reducing spending?",
  );
  return lines.join("\n");
}
