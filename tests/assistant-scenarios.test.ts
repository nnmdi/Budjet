import assert from "node:assert/strict";
import { test } from "node:test";
import {
  scenarioAnswer,
  recommendationAnswer,
  upcomingCashflowAnswer,
} from "../server/assistant-scenarios";
import { assistantContext, localAnswer } from "../server/assistant";
import {
  assistantStarterGroups,
  isAssistantStarter,
} from "../src/domain/assistant-prompts";
import {
  createBudget,
  emptyLedger,
  normalizeLedger,
  type Ledger,
} from "../src/domain/ledger";

const now = new Date("2026-12-23T12:00:00Z");
function fixture(): Ledger {
  let ledger = createBudget(
    { ...emptyLedger(), timeZone: "UTC" },
    "Savings",
    500,
    "save",
  );
  ledger = createBudget(ledger, "Living", 1000, "living");
  ledger.budgets.Savings.targetBalance = 2000;
  ledger.transactions = [
    {
      id: "p",
      budget: "Living",
      date: "2026-12-20",
      type: "expense",
      amount: 100,
      description: "Posted",
      recurrence: "one-time",
    },
    {
      id: "s",
      budget: "Living",
      date: "2026-12-30",
      type: "profit",
      amount: 600,
      description: "Scheduled",
      recurrence: "one-time",
    },
    {
      id: "rent",
      budget: "Living",
      date: "2027-01-01",
      type: "expense",
      amount: 300,
      description: "Scheduled rent",
      recurrence: "one-time",
    },
    {
      id: "later",
      budget: "Savings",
      date: "2027-03-01",
      type: "profit",
      amount: 20,
      description: "Scheduled later",
      recurrence: "one-time",
    },
  ];
  ledger.bills = [
    {
      id: "b",
      budget: "Living",
      name: "Rent",
      amount: 300,
      type: "expense",
      icon: "rent",
      frequency: "Monthly",
      dueDate: "2027-01-01",
      anchorDate: "2027-01-01",
    },
    {
      id: "c",
      budget: "Living",
      name: "Subscription",
      amount: 9.99,
      type: "expense",
      icon: "subscription",
      frequency: "Monthly",
      dueDate: "2026-12-31",
      anchorDate: "2026-12-31",
    },
    {
      id: "d",
      name: "Overdue",
      amount: 20,
      type: "expense",
      icon: "rent",
      frequency: "Monthly",
      dueDate: "2026-12-01",
      anchorDate: "2026-12-01",
    },
  ];
  return normalizeLedger(ledger, now);
}
const ask = (q: string, h: string[] = [], ledger = fixture()) =>
  scenarioAnswer(q, h, ledger, now);
const projection = (q: string, h: string[] = [], ledger = fixture()) => {
  const result = ask(q, h, ledger);
  assert.equal(result?.kind, "projection", result?.answer);
  assert.ok(result?.projection);
  return result.projection;
};

test("paycheck savings scenario asks for frequency, payday and savings scope, remembers follow-ups", () => {
  const q = "If I save $150 every paycheck, how much will I have by August?";
  assert.match(ask(q)!.answer, /next payday/i);
  const next = "Biweekly starting 2026-12-30";
  assert.match(ask(next, [q])!.answer, /existing budget/i);
  const p = projection('use "Savings"', [q, next]);
  assert.equal(p.through, "2027-08-01");
  assert.equal(p.occurrences, 16);
  assert.equal(p.openingCents, 50000);
  assert.equal(p.scheduledIncomeCents, 2000);
  assert.equal(p.alternatives[0].projectedCents, 292000);
  assert.equal(p.goalCents, 200000);
  assert.match(p.assumptions.join(" "), /not new total wealth/);
  const revised = projection("$200 instead", [q, next, 'use "Savings"']);
  assert.equal(revised.alternatives[0].projectedCents, 372000);
});
test("savings contributions in a separate goal start from zero and do not count unrelated income or expenses", () => {
  const p = projection(
    "Compare saving $150 vs $200 weekly starting today by 2027-01-06, new savings",
  );
  assert.equal(p.occurrences, 3);
  assert.equal(p.openingCents, 0);
  assert.equal(p.baselineCents, 0);
  assert.deepEqual(
    p.alternatives.map((a) => a.projectedCents),
    [45000, 60000],
  );
  assert.match(
    p.assumptions.join(" "),
    /no existing ledger income or bills included/i,
  );
});
test("scheduled income, future expenses, recurring occurrences and matched duplicates reconcile in cents", () => {
  const ledger = fixture();
  const before = structuredClone(ledger);
  const p = projection("What if I spend $100 by 2027-02-01?", [], ledger);
  assert.equal(p.openingCents, 140000);
  assert.equal(p.scheduledIncomeCents, 60000);
  assert.equal(p.scheduledExpenseCents, 30000);
  assert.equal(p.recurringExpenseCents, 31998);
  assert.equal(p.matchedOccurrences, 1);
  assert.equal(p.overdueBills, 1);
  assert.equal(p.baselineCents, 138002);
  assert.equal(p.alternatives[0].projectedCents, 128002);
  assert.deepEqual(ledger, before);
});
test("named budget isolates the scope and excludes other budgets and unassigned bills", () => {
  const p = projection('What if I spend $100 from "Savings" by 2027-02-01?');
  assert.equal(p.scope, "Savings");
  assert.equal(p.baselineCents, 50000);
  assert.equal(p.alternatives[0].projectedCents, 40000);
  assert.equal(p.unassignedBills, 1);
});
test("monthly contributions clamp at month end without drift; future projected date is inclusive", () => {
  const p = projection(
    "Save $0.10 monthly starting 2027-01-31 by 2027-03-31, starting with $12.34",
  );
  assert.equal(p.occurrences, 3);
  assert.equal(p.alternatives[0].projectedCents, 1264);
});
test("one-time expense and relative horizon never confuse opening balance with income", () => {
  const p = projection("Can I afford $200?");
  assert.equal(p.through, "2026-12-23");
  assert.equal(p.alternatives[0].projectedCents, 120000);
  assert.equal(
    projection("What if I spend $100 next week?").through,
    "2026-12-30",
  );
  assert.equal(
    projection("If I receive $100 on 2027-01-10").firstOccurrence,
    "2027-01-10",
  );
});
test("unclear or unsupported inputs ask rather than invent a calculation", () => {
  for (const q of [
    "If I save $150 every paycheck by August?",
    "What if I spend $100 and save $200?",
    "What if I spend $100 with 5% interest?",
    "What if I spend $1.234?",
    "What if I spend $100 by 2027-02-30?",
    "What if I spend $100 by August 15?",
    "If I earn $100 every 3 weeks by August?",
    'What if I spend $100 from "Unknown"?',
    "What if I spend $100 by 2030-01-01?",
    "What if I spend $100k?",
    "What if I earn $100 weekly starting 2026-12-22 by August?",
  ])
    assert.equal(ask(q)?.kind, "clarification", q);
});
test("scenario memory resets upon an unrelated question and cannot change action silently", () => {
  const q = "Save $100 weekly starting today by 2027-01-06, new savings";
  assert.equal(ask("$200 instead", [q, "Summarize my finances"]), undefined);
  assert.equal(ask("What if I spend $200 instead", [q])?.kind, "clarification");
  assert.equal(
    projection("Spend $50", [q]).alternatives[0].projectedCents,
    135000,
  );
});
test("recommendations identify largest actual spending budget, distinguish posted net, and use a goal gap", () => {
  const a = recommendationAnswer(
    "What spending habits should I improve?",
    assistantContext(fixture(), now),
  )!;
  assert.match(a, /Living.*\$100.00/);
  assert.match(a, /some of those costs may be essential/);
  assert.match(a, /Savings.*\$1,500.00/);
  assert.match(
    recommendationAnswer(
      "recommend",
      assistantContext({ ...emptyLedger(), timeZone: "UTC" }, now),
    )!,
    /haven’t recorded any spending/i,
  );
});

test("a payday-frequency reply is not mistaken for a new income scenario", () => {
  const q = "If I save $150 every paycheck, how much will I have by August?";
  const future = "I get paid biweekly";
  assert.match(ask(future, [q])!.answer, /existing budget/i);
  assert.match(ask("new savings", [q, future])!.answer, /first contribution/i);
  assert.equal(
    projection("my next payday is 2026-12-30", [q, future, "new savings"])
      .alternatives[0].projectedCents,
    240000,
  );
});

test("all researched starters have a meaningful deterministic response or clarification", () => {
  const ledger = fixture();
  const f = assistantContext(ledger, now);
  const checks = [
    /No.*\$100.00|Yes.*\$100.00/,
    /Expected money in: \$600.00. Expected money out: \$309.99/,
    /Living: \$100.00/,
    /all of last month/,
    /Savings: \$500.00 of \$2,000.00/,
    /next payday/i,
    /biggest spending category/,
    /projected \$1,300.00/,
  ];
  const questions = assistantStarterGroups.flatMap((group) => group.questions);
  assert.equal(questions.length, checks.length);
  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const scenario = scenarioAnswer(q, [], ledger, now);
    const answer =
      scenario?.answer ??
      upcomingCashflowAnswer(q, ledger, now) ??
      recommendationAnswer(q, f) ??
      localAnswer(q, f);
    assert.ok(isAssistantStarter(q));
    assert.match(answer, checks[i], q);
  }
  assert.equal(isAssistantStarter("not a suggested question"), false);
});

test("30-day bills and income outlook includes recurring items only once and reports overdue exclusions", () => {
  const ledger = fixture();
  const before = structuredClone(ledger);
  const answer = upcomingCashflowAnswer(
    "How much income and bill payments should I expect in the next 30 days?",
    ledger,
    now,
  )!;
  assert.match(answer, /By January 22, 2027/);
  assert.match(
    answer,
    /Expected money in: \$600.00. Expected money out: \$309.99/,
  );
  assert.match(answer, /could have \$1,690.01 left/);
  assert.match(answer, /1 possible duplicate bill/);
  assert.match(answer, /1 overdue repeating bill or income item/);
  assert.match(answer, /estimate, not a guarantee/);
  assert.deepEqual(ledger, before);
  assert.equal(
    upcomingCashflowAnswer("What is my balance today?", ledger, now),
    undefined,
  );
});

test("quick answers and calendar picks complete a savings scenario with exact figures", () => {
  const history = [
    "If I save $50 every paycheck, how much could I put aside for emergencies?",
  ];
  const frequency = ask(history[0])!;
  assert.equal(frequency.kind, "clarification");
  assert.deepEqual(
    frequency.choices?.map((c) => c.label),
    ["Every week", "Every 2 weeks", "Every month"],
  );
  const selectFrequency = frequency.choices![1].question;
  const scope = ask(selectFrequency, history)!;
  history.push(selectFrequency);
  assert.equal(scope.choices?.[0].label, "Start from $0");
  const zero = scope.choices![0].question;
  const horizon = ask(zero, history)!;
  history.push(zero);
  assert.equal(horizon.dateChoice?.kind, "end");
  const end = "by 2027-01-20";
  const first = ask(end, history)!;
  history.push(end);
  assert.deepEqual(first.dateChoice, {
    kind: "start",
    min: "2026-12-23",
    max: "2027-01-20",
  });
  const p = projection("starting 2026-12-23", history);
  assert.equal(p.action, "save");
  assert.equal(p.occurrences, 3);
  assert.equal(p.alternatives[0].projectedCents, 15000);
});
test("one-time quick answer and date range boundaries remain deterministic", () => {
  const q = "If I save $50?";
  assert.ok(ask(q)?.choices?.some((c) => c.question === "once"));
  const p = projection("starting with $0", [q, "once"]);
  assert.equal(p.occurrences, 1);
  assert.equal(p.alternatives[0].projectedCents, 5000);
  const past = ask("If I save $50 weekly starting with $0 by 2026-12-01")!;
  assert.equal(past.dateChoice?.kind, "end");
  assert.equal(past.dateChoice?.min, "2026-12-23");
});
test("quick frequency replies do not silently select a budget with the same name", () => {
  const ledger = fixture();
  ledger.budgets.Weekly = {
    ...ledger.budgets.Savings,
    id: "weekly",
    name: "Weekly",
  };
  const first = ask("If I save $50 every paycheck?", [], ledger)!;
  const reply = ask(
    first.choices![0].question,
    ["If I save $50 every paycheck?"],
    ledger,
  )!;
  assert.equal(reply.kind, "clarification");
  assert.match(reply.answer, /existing budget/);
});

test("natural-language comparison with every two weeks continues to exact separate savings projections", () => {
  const q = "Compare saving $100 versus $200 every two weeks.";
  const scope = ask(q)!;
  assert.equal(scope.kind, "clarification");
  assert.match(scope.answer, /existing budget/i);
  const zero = scope.choices![0].question;
  const horizon = ask(zero, [q])!;
  assert.equal(horizon.dateChoice?.kind, "end");
  const end = "by 2027-01-20";
  const start = ask(end, [q, zero])!;
  assert.equal(start.dateChoice?.kind, "start");
  const p = projection("starting 2026-12-23", [q, zero, end]);
  assert.equal(p.frequency, "Bi-weekly");
  assert.equal(p.occurrences, 3);
  assert.deepEqual(
    p.alternatives.map((a) => a.projectedCents),
    [30000, 60000],
  );
});
test("an independent list of questions resets ambiguous scenario memory", () => {
  const q = "If I save $150 weekly starting today by 2027-01-20, new savings";
  const batch =
    "1. What if I spend $20?\n2. How much money do I currently have?";
  assert.equal(ask("$200 instead", [q, batch]), undefined);
});
test("comparison can continue with a redundant frequency and a bare existing budget name", () => {
  const ledger = createBudget(fixture(), "test", 645, "manual-case");
  const question = "Compare saving $100 versus $200 every two weeks.";
  assert.match(ask("biweekly", [question], ledger)!.answer, /existing budget/);
  const horizon = ask("test", [question, "biweekly"], ledger)!;
  assert.equal(horizon.dateChoice?.kind, "end");
  const result = projection(
    "starting today",
    [question, "biweekly", "test", "by 2027-01-20"],
    ledger,
  );
  assert.equal(result.scope, "test");
  assert.deepEqual(
    result.alternatives.map((a) => a.projectedCents),
    [94500, 124500],
  );
});

const comparisonHistory = [
  "Compare saving $100 versus $200 every two weeks.",
  "starting with $0",
  "in 1 month",
  "starting today",
];

test("manual Luna conversation edits exactly one comparison option and preserves all assumptions", () => {
  const initial = projection(
    comparisonHistory.at(-1)!,
    comparisonHistory.slice(0, -1),
  );
  const p = projection(
    "What if I increase the $200 to $250?",
    comparisonHistory,
  );
  assert.equal(p.frequency, initial.frequency);
  assert.equal(p.through, initial.through);
  assert.equal(p.firstOccurrence, initial.firstOccurrence);
  assert.equal(p.openingCents, initial.openingCents);
  assert.equal(p.scope, initial.scope);
  assert.equal(p.occurrences, 3);
  assert.deepEqual(
    p.alternatives.map((a) => a.projectedCents),
    [30000, 75000],
  );
});

test("explicit edits accept replace, reduce, bare dollars, and cents without changing other details", () => {
  const phrases = [
    ["Replace $200 with $250", 75000],
    ["Reduce the $200 contribution to $125.75", 37725],
    ["Change 200 to 250", 75000],
    ["What if I raise $200 to $1,250.50?", 375150],
  ] as const;
  for (const [phrase, expected] of phrases) {
    const p = projection(phrase, comparisonHistory);
    assert.deepEqual(
      p.alternatives.map((a) => a.projectedCents),
      [30000, expected],
      phrase,
    );
  }
});

test("ambiguous amount revisions ask which option to change and recover with a quick answer", () => {
  const edit = "What if I increase that to $250?";
  const reply = ask(edit, comparisonHistory)!;
  assert.equal(reply.kind, "clarification");
  assert.equal(reply.choices?.length, 2);
  assert.match(reply.answer, /Which amount/);
  const p = projection(reply.choices![1].question, [
    ...comparisonHistory,
    edit,
  ]);
  assert.deepEqual(
    p.alternatives.map((a) => a.projectedCents),
    [30000, 75000],
  );
});

test("unknown and duplicate amount revisions retain the last valid comparison without calculating a guess", () => {
  const wrong = "Change $150 to $250";
  const r = ask(wrong, comparisonHistory)!;
  assert.equal(r.kind, "clarification");
  assert.equal(r.projection, undefined);
  assert.equal(r.choices?.length, 2);
  const p = projection("change $200 to $250", [...comparisonHistory, wrong]);
  assert.deepEqual(
    p.alternatives.map((a) => a.amountCents),
    [10000, 25000],
  );
  assert.equal(
    ask("change $200 to $100", comparisonHistory)?.kind,
    "clarification",
  );
  assert.equal(
    ask("change $200 to $0", comparisonHistory)?.kind,
    "clarification",
  );
});

test("bare new comparison replaces both amounts; recurring clarification keeps the existing frequency", () => {
  const old = "What if I increase that to $250?";
  const p = projection("200 vs 250", [...comparisonHistory, old]);
  assert.deepEqual(
    p.alternatives.map((a) => a.projectedCents),
    [60000, 75000],
  );
  const next = projection("recurring", [
    ...comparisonHistory,
    old,
    "200 vs 250",
  ]);
  assert.deepEqual(next.alternatives, p.alternatives);
  assert.equal(next.firstOccurrence, p.firstOccurrence);
  assert.equal(next.through, p.through);
  assert.equal(next.frequency, "Bi-weekly");
});

test("single option revision with a shorthand dollar amount preserves budget scope", () => {
  const history = [
    'Save $100 every 14 days starting today by 2027-01-20 into "Savings"',
  ];
  const p = projection("What if I increase that to $150?", history);
  assert.equal(p.scope, "Savings");
  assert.equal(p.occurrences, 3);
  assert.equal(p.alternatives[0].projectedCents, 95000);
});

test("a new starting month after the deadline asks for a valid new end date", () => {
  const edit = "What if I start saving in February instead?";
  const r = ask(edit, comparisonHistory)!;
  assert.equal(r.kind, "clarification");
  assert.equal(r.dateChoice?.kind, "end");
  assert.equal(r.dateChoice?.min, "2027-02-01");
  const p = projection("by 2027-03-01", [...comparisonHistory, edit]);
  assert.equal(p.firstOccurrence, "2027-02-01");
  assert.equal(p.through, "2027-03-01");
  assert.deepEqual(
    p.alternatives.map((a) => a.projectedCents),
    [30000, 60000],
  );
});

test("revision does not reuse a scenario after an unrelated question or unsafe initial input", () => {
  assert.equal(
    ask("change $200 to $250", [
      ...comparisonHistory,
      "How much money do I have?",
    ]),
    undefined,
  );
  assert.equal(
    ask("change $200 to $250", ["What if I save $200 with 5% interest?"])?.kind,
    "clarification",
  );
  assert.equal(
    ask("What if I start paying in February instead?", comparisonHistory)?.kind,
    "clarification",
  );
});

test("deadline and cadence revisions retain the existing comparison", () => {
  const extended = projection(
    "What if I extend it to March?",
    comparisonHistory,
  );
  assert.equal(extended.through, "2027-03-01");
  assert.equal(extended.firstOccurrence, "2026-12-23");
  assert.equal(extended.occurrences, 5);
  assert.deepEqual(
    extended.alternatives.map((a) => a.projectedCents),
    [50000, 100000],
  );
  const weekly = projection("weekly", comparisonHistory);
  assert.equal(weekly.frequency, "Weekly");
  assert.equal(weekly.through, "2027-01-23");
  assert.equal(weekly.occurrences, 5);
});
test("unrelated questions and unknown hypothetical changes do not replay stale results", () => {
  assert.equal(
    ask("And how much did I spend this week?", comparisonHistory),
    undefined,
  );
  assert.equal(
    ask("What if I skip the next one?", comparisonHistory)?.kind,
    "clarification",
  );
  assert.equal(
    ask("What if I make it $250 weekly instead?", comparisonHistory)?.kind,
    "clarification",
  );
  assert.equal(
    ask("change $150 to $100", comparisonHistory)?.choices,
    undefined,
  );
});
test("exact-cent comparisons and revisions reconcile across fixed daily and weekly cadences", () => {
  for (const [cadence, step] of [
    ["daily", 1],
    ["weekly", 7],
    ["biweekly", 14],
  ] as const) {
    for (const days of [0, 13, 28, 60]) {
      const end = new Date(now.getTime() + days * 86400000)
        .toISOString()
        .slice(0, 10);
      const prompt = `Compare saving $0.11 vs $99.99 ${cadence} starting today by ${end}, starting with $12.34`;
      const expected = Math.floor(days / step) + 1;
      const p = projection(prompt);
      assert.equal(p.occurrences, expected);
      assert.deepEqual(
        p.alternatives.map((a) => a.projectedCents),
        [1234 + 11 * expected, 1234 + 9999 * expected],
      );
      const revised = projection("Change $99.99 to $123.45", [prompt]);
      assert.deepEqual(
        revised.alternatives.map((a) => a.projectedCents),
        [1234 + 11 * expected, 1234 + 12345 * expected],
      );
    }
  }
});

test("scenario context survives more than eight successive amount edits", () => {
  const initial =
    'Save $100 every 14 days starting today by 2027-01-20 into "Savings"';
  const history = [
    initial,
    ...Array.from(
      { length: 12 },
      (_, i) => `What if I increase that to $${150 + i}?`,
    ),
  ];
  const p = projection("What if I increase that to $250?", history);
  assert.equal(p.scope, "Savings");
  assert.equal(p.frequency, "Bi-weekly");
  assert.equal(p.occurrences, 3);
  assert.equal(p.alternatives[0].projectedCents, 125000);
});

test("reported Luna comparison accepts a starting-from balance and spoken duration without counting it as an alternative", () => {
  const day = new Date("2026-12-26T12:00:00Z");
  const ledger = fixture();
  const history = [
    "Compare saving $100 versus $200 every two weeks for three months, starting from $0.",
  ];
  const first = scenarioAnswer(history[0], [], ledger, day)!;
  assert.equal(first.kind, "clarification");
  assert.match(first.answer, /first contribution/);
  assert.equal(first.dateChoice?.kind, "start");
  assert.ok(first.choices?.some((c) => c.question === "starting today"));
  const p = scenarioAnswer("starting today", history, ledger, day)!.projection!;
  assert.equal(p.separateSavings, true);
  assert.equal(p.openingCents, 0);
  assert.equal(p.firstOccurrence, "2026-12-26");
  assert.equal(p.through, "2027-03-26");
  assert.equal(p.frequency, "Bi-weekly");
  assert.equal(p.occurrences, 7);
  assert.deepEqual(
    p.alternatives.map((a) => a.projectedCents),
    [70000, 140000],
  );
  history.push("starting today");
  const edit = "What if I increase the $200 to $250?";
  const revised = scenarioAnswer(edit, history, ledger, day)!.projection!;
  assert.equal(revised.through, p.through);
  assert.equal(revised.firstOccurrence, p.firstOccurrence);
  assert.deepEqual(
    revised.alternatives.map((a) => a.projectedCents),
    [70000, 175000],
  );
  history.push(edit);
  const extended = scenarioAnswer(
    "What if I extend that to six months?",
    history,
    ledger,
    day,
  )!.projection!;
  assert.equal(extended.through, "2027-06-26");
  assert.equal(extended.firstOccurrence, p.firstOccurrence);
  assert.equal(extended.occurrences, 14);
  assert.deepEqual(
    extended.alternatives.map((a) => a.projectedCents),
    [140000, 350000],
  );
});

test("relative duration starts at the confirmed first contribution, while an 'in' horizon starts today", () => {
  const initial =
    "Compare saving $100 vs $200 every two weeks for 3 months, starting from $25, starting 2027-01-31.";
  const p = projection(initial);
  assert.equal(p.firstOccurrence, "2027-01-31");
  assert.equal(p.through, "2027-04-30");
  assert.equal(p.openingCents, 2500);
  assert.equal(p.occurrences, 7);
  assert.deepEqual(
    p.alternatives.map((a) => a.projectedCents),
    [72500, 142500],
  );
  const moved = projection("What if I start saving in February instead?", [
    initial,
  ]);
  assert.equal(moved.firstOccurrence, "2027-02-01");
  assert.equal(moved.through, "2027-05-01");
  const fixed = projection("by 2027-03-01", [initial]);
  assert.equal(fixed.through, "2027-03-01");
  const fromToday = projection(
    "Save $100 weekly starting tomorrow in three months, starting from $0",
  );
  assert.equal(fromToday.firstOccurrence, "2026-12-24");
  assert.equal(fromToday.through, "2027-03-23");
});

test("duration alone does not imply contribution frequency or allow invalid, conflicting, or duplicate inputs", () => {
  assert.match(
    ask("Save $100 for a month starting from $0")!.answer,
    /How often/,
  );
  for (const input of [
    "Compare saving $100 vs $200 vs $250 weekly for three months starting from $0",
    "Compare saving $100 vs $200 weekly for 0 months starting from $0",
    "Compare saving $100 vs $200 weekly for 2.5 months starting from $0",
    "Compare saving $100 vs $200 weekly for 25 months starting from $0",
    "Compare saving $100 vs $200 weekly for three months by 2027-02-01 starting from $0",
    "Compare saving $100 vs $200 weekly for three months starting from $0 starting with $25",
    "Compare saving $100 vs $200 weekly for three months starting from $0 into Savings",
  ])
    assert.equal(ask(input)?.kind, "clarification", input);
  const q = "Compare saving $100 vs $200 every two weeks starting from $0.";
  const r = ask("for three months", [q])!;
  assert.equal(r.dateChoice?.kind, "start");
  const p = projection("starting tomorrow", [q, "for three months"]);
  assert.equal(p.through, "2027-03-24");
});
