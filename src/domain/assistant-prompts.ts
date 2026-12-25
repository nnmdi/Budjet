export const ASSISTANT_HISTORY_LIMIT = 24;
// Original wording adapted from recurring themes in public budgeting FAQs.
// Source mapping and scope: docs/ASSISTANT_STARTER_QUESTIONS.md.
export const assistantStarterGroups = [
  {
    title: "Cash flow",
    questions: [
      "Am I spending more than I earn this month?",
      "How much income and bill payments should I expect in the next 30 days?",
    ],
  },
  {
    title: "Spending",
    questions: [
      "Which budgets account for most of my spending?",
      "How has my spending changed since last month?",
    ],
  },
  {
    title: "Savings goals",
    questions: [
      "How close am I to my savings goals?",
      "If I save $50 every paycheck, how much could I put aside for emergencies?",
    ],
  },
  {
    title: "Money decisions",
    questions: [
      "What spending habits should I improve?",
      "Can I afford a $100 purchase?",
    ],
  },
] as const;

export const isAssistantStarter = (question: string) =>
  assistantStarterGroups.some((group) =>
    group.questions.some(
      (q) => q.toLowerCase() === question.trim().toLowerCase(),
    ),
  );
