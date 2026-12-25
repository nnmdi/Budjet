import "./dom";
import React from "react";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, fireEvent, waitFor, cleanup } from "@testing-library/react";
import AssistantChat from "../src/components/AssistantChat";
import { assistantStarterGroups } from "../src/domain/assistant-prompts";
afterEach(cleanup);
test("assistant UI defaults to local analytics, supports explicit model opt-in and clearing chat", async () => {
  const native = globalThis.fetch;
  const calls: any[] = [];
  globalThis.fetch = async (url, opts) => {
    if (String(url).endsWith("/status"))
      return new Response(JSON.stringify({ modelAvailable: true }));
    calls.push(JSON.parse(String(opts?.body)));
    return new Response(
      JSON.stringify({
        answer: "Verified answer",
        mode: calls.at(-1).useModel ? "ai" : "local",
        asOf: "2026-12-23",
      }),
    );
  };
  try {
    const view = render(<AssistantChat enabled={true} shared={false} />);
    await waitFor(() =>
      assert.equal(
        (view.getByLabelText("Use external AI model") as HTMLInputElement)
          .disabled,
        false,
      ),
    );
    fireEvent.click(
      view.getByRole("button", {
        name: "Am I spending more than I earn this month?",
      }),
    );
    await waitFor(() => assert.ok(view.getByText("Verified answer")));
    assert.equal(calls[0].useModel, false);
    fireEvent.click(view.getByLabelText("Use external AI model"));
    fireEvent.change(view.getByLabelText("Ask about your finances"), {
      target: { value: "How much did I spend?" },
    });
    fireEvent.click(view.getByRole("button", { name: "Send question" }));
    await waitFor(() =>
      assert.equal(view.getAllByText("Verified answer").length, 2),
    );
    assert.equal(calls[1].useModel, true);
    assert.deepEqual(calls[1].previousQuestions, [
      "Am I spending more than I earn this month?",
    ]);
    fireEvent.click(view.getByRole("button", { name: "Clear chat" }));
    assert.equal(view.queryByText("Verified answer"), null);
  } finally {
    globalThis.fetch = native;
  }
});
test("guest and shared workspace cannot initiate personal assistant requests", () => {
  const view = render(<AssistantChat enabled={false} shared={false} />);
  assert.ok(view.getByText("Sign in to use your assistant"));
  view.rerender(<AssistantChat enabled={true} shared={true} />);
  assert.ok(view.getByText("Switch to your personal workspace"));
  assert.equal(view.queryByRole("button", { name: "Send question" }), null);
});

test("scenario UI leads with the AI interpretation and keeps exact results visible", async () => {
  const native = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).endsWith("/status"))
      return new Response(JSON.stringify({ modelAvailable: true }));
    return new Response(
      JSON.stringify({
        answer: "Projected balance is $450.00. Assumes three contributions.",
        mode: "local",
        scenarioKind: "projection",
        projection: {
          scope: "Separate savings scenario",
          through: "2027-01-06",
          baselineCents: 0,
          alternatives: [
            { amountCents: 15000, changeCents: 45000, projectedCents: 45000 },
            { amountCents: 20000, changeCents: 60000, projectedCents: 60000 },
          ],
        },
        interpretation: "Consider the timing of your contributions.",
      }),
    );
  };
  try {
    const view = render(<AssistantChat enabled={true} shared={false} />);
    await waitFor(() =>
      assert.equal(
        (view.getByLabelText("Use external AI model") as HTMLInputElement)
          .disabled,
        false,
      ),
    );
    fireEvent.click(view.getByLabelText("Use external AI model"));
    fireEvent.change(view.getByLabelText("Ask about your finances"), {
      target: { value: "Save $150 weekly" },
    });
    fireEvent.click(view.getByRole("button", { name: "Send question" }));
    await waitFor(() => assert.ok(view.getByText("AI assistant")));
    const primary = view.getByText(
      "Consider the timing of your contributions.",
    );
    assert.equal(primary.className, "assistant-answer");
    assert.equal(primary.closest("details"), null);
    const preview = view.getByRole("region", { name: "Verified projection" });
    assert.match(preview.textContent!, /\$450.00/);
    assert.match(preview.textContent!, /\$600.00/);
    const disclosure = view
      .getByText("How we calculated this")
      .closest("details")!;
    assert.equal(disclosure.open, false);
    assert.match(disclosure.textContent!, /Assumes three contributions/);
    assert.match(disclosure.textContent!, /Calculation details/);
  } finally {
    globalThis.fetch = native;
  }
});

test("recommendation interpretation is primary while verified analysis is initially collapsed", async () => {
  const native = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).endsWith("/status"))
      return new Response(JSON.stringify({ modelAvailable: true }));
    return new Response(
      JSON.stringify({
        answer: "Verified local spending is $105.00.",
        mode: "local",
        interpretation: "Start by reviewing flexible expenses.",
        facts: {
          balanceCents: 50000,
          incomeCents: 25000,
          spendingCents: 10500,
          netCents: 14500,
        },
      }),
    );
  };
  try {
    const view = render(<AssistantChat enabled={true} shared={false} />);
    await waitFor(() =>
      assert.equal(
        (view.getByLabelText("Use external AI model") as HTMLInputElement)
          .disabled,
        false,
      ),
    );
    fireEvent.click(view.getByLabelText("Use external AI model"));
    fireEvent.click(
      view.getByRole("button", {
        name: "What spending habits should I improve?",
      }),
    );
    await waitFor(() =>
      assert.ok(view.getByText("Start by reviewing flexible expenses.")),
    );
    assert.equal(
      view
        .getByText("Start by reviewing flexible expenses.")
        .closest("details"),
      null,
    );
    const disclosure = view
      .getByText("See the budget analysis and numbers")
      .closest("details")!;
    assert.equal(disclosure.open, false);
    assert.match(
      disclosure.textContent!,
      /Verified local spending is \$105.00/,
    );
    assert.match(disclosure.textContent!, /Spending this month/);
    disclosure.open = true;
    assert.ok(disclosure.open);
  } finally {
    globalThis.fetch = native;
  }
});

test("local estimated balance remains visible if interpretation is unavailable", async () => {
  const native = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).endsWith("/status"))
      return new Response(JSON.stringify({ modelAvailable: true }));
    return new Response(
      JSON.stringify({
        answer: "Verified calculation: $480.00.",
        mode: "local",
        scenarioKind: "projection",
        interpretationUnavailable: true,
        projection: {
          scope: "All budgets",
          through: "2026-12-23",
          baselineCents: 50000,
          alternatives: [
            { amountCents: 2000, changeCents: -2000, projectedCents: 48000 },
          ],
        },
      }),
    );
  };
  try {
    const view = render(<AssistantChat enabled={true} shared={false} />);
    await waitFor(() =>
      assert.equal(
        (view.getByLabelText("Use external AI model") as HTMLInputElement)
          .disabled,
        false,
      ),
    );
    fireEvent.click(view.getByLabelText("Use external AI model"));
    fireEvent.change(view.getByLabelText("Ask about your finances"), {
      target: { value: "What if I spend $20?" },
    });
    fireEvent.click(view.getByRole("button", { name: "Send question" }));
    await waitFor(() =>
      assert.ok(view.getByText("Verified calculation: $480.00.")),
    );
    assert.equal(view.getByText("$480.00").closest("details"), null);
    assert.ok(
      view.getByText(
        "AI is unavailable right now. Your budget calculation is still available.",
      ),
    );
    assert.equal(view.queryByText("AI assistant"), null);
  } finally {
    globalThis.fetch = native;
  }
});

test("all researched starter questions are grouped and submit the exact question without model opt-in", async () => {
  const native = globalThis.fetch;
  const calls: any[] = [];
  globalThis.fetch = async (url, opts) => {
    if (String(url).endsWith("/status"))
      return new Response(JSON.stringify({ modelAvailable: false }));
    calls.push(JSON.parse(String(opts?.body)));
    return new Response(
      JSON.stringify({ answer: "Local result", mode: "local" }),
    );
  };
  try {
    const view = render(<AssistantChat enabled={true} shared={false} />);
    for (const group of assistantStarterGroups) {
      assert.ok(view.getByRole("region", { name: group.title }));
      for (const q of group.questions) {
        fireEvent.click(view.getByRole("button", { name: q }));
        await waitFor(() => assert.ok(view.getByText("Local result")));
        assert.equal(calls.at(-1).question, q);
        assert.equal(calls.at(-1).useModel, false);
        fireEvent.click(view.getByRole("button", { name: "Clear chat" }));
        assert.equal(view.queryByText("Local result"), null);
      }
    }
    assert.equal(calls.length, 8);
  } finally {
    globalThis.fetch = native;
  }
});

test("quick replies and calendar control send supported follow-ups; keyboard sends a new question", async () => {
  const native = globalThis.fetch;
  const calls: any[] = [];
  globalThis.fetch = async (url, opts) => {
    if (String(url).endsWith("/status"))
      return new Response(JSON.stringify({ modelAvailable: false }));
    calls.push(JSON.parse(String(opts?.body)));
    const result =
      calls.length === 1
        ? {
            answer: "How often?",
            scenarioKind: "clarification",
            choices: [{ label: "Every 2 weeks", question: "biweekly" }],
          }
        : calls.length === 2
          ? {
              answer: "Choose a date.",
              scenarioKind: "clarification",
              dateChoice: {
                kind: "start",
                min: "2026-12-23",
                max: "2027-01-20",
              },
            }
          : { answer: "Done", mode: "local" };
    return new Response(JSON.stringify(result));
  };
  try {
    const view = render(<AssistantChat enabled shared={false} />);
    const input = view.getByLabelText("Ask about your finances");
    fireEvent.change(input, { target: { value: "Save $50" } });
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    assert.equal(calls.length, 0);
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() =>
      assert.ok(view.getByRole("button", { name: "Every 2 weeks" })),
    );
    fireEvent.click(view.getByRole("button", { name: "Every 2 weeks" }));
    await waitFor(() => assert.ok(view.getByLabelText("First date")));
    assert.equal(view.queryByRole("button", { name: "Every 2 weeks" }), null);
    const dateButton = view.getByRole("button", {
      name: "Use this date",
    }) as HTMLButtonElement;
    assert.equal(dateButton.disabled, true);
    fireEvent.change(view.getByLabelText("First date"), {
      target: { value: "2027-01-25" },
    });
    assert.equal(dateButton.disabled, true);
    fireEvent.change(view.getByLabelText("First date"), {
      target: { value: "2026-12-30" },
    });
    assert.equal(dateButton.disabled, false);
    fireEvent.click(dateButton);
    await waitFor(() => assert.ok(view.getByText("Done")));
    assert.equal(calls[2].question, "starting 2026-12-30");
    assert.deepEqual(calls[2].previousQuestions, ["Save $50", "biweekly"]);
    assert.equal(calls[2].useModel, false);
  } finally {
    globalThis.fetch = native;
  }
});

test("multiple question answers remain visible and separated even with an AI summary", async () => {
  const native = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).endsWith("/status"))
      return new Response(JSON.stringify({ modelAvailable: true }));
    return new Response(
      JSON.stringify({
        answer: "Complete evidence",
        batchAnswers: [
          {
            question: "How much money do I have?",
            answer: "You have $645.00.",
          },
          { question: "How much did I spend?", answer: "You spent $105.00." },
        ],
        interpretation: "Check your bills before spending.",
      }),
    );
  };
  try {
    const view = render(<AssistantChat enabled shared={false} />);
    fireEvent.change(view.getByLabelText("Ask about your finances"), {
      target: { value: "How much money do I have?\nHow much did I spend?" },
    });
    fireEvent.click(view.getByRole("button", { name: "Send question" }));
    await waitFor(() =>
      assert.ok(
        view.getByRole("region", { name: "Answers to your questions" }),
      ),
    );
    const batch = view.getByRole("region", {
      name: "Answers to your questions",
    });
    assert.match(batch.textContent!, /You have \$645.00/);
    assert.match(batch.textContent!, /You spent \$105.00/);
    assert.match(batch.textContent!, /Check your bills before spending/);
    assert.equal(batch.closest("details"), null);
  } finally {
    globalThis.fetch = native;
  }
});

test("navigating away and back preserves session conversation; changing scope clears it", async () => {
  const native = globalThis.fetch;
  const calls: any[] = [];
  globalThis.fetch = async (url, opts) => {
    if (String(url).endsWith("/status"))
      return new Response(JSON.stringify({ modelAvailable: false }));
    calls.push(JSON.parse(String(opts?.body)));
    return new Response(
      JSON.stringify({
        answer: "Verified session response",
        mode: "local",
        asOf: "2026-12-25",
      }),
    );
  };
  try {
    const view = render(
      <AssistantChat key="a-personal" enabled shared={false} visible />,
    );
    fireEvent.change(view.getByLabelText("Ask about your finances"), {
      target: { value: "Save $100 weekly" },
    });
    fireEvent.click(view.getByRole("button", { name: "Send question" }));
    await waitFor(() => assert.ok(view.getByText("Verified session response")));
    view.rerender(
      <AssistantChat key="a-personal" enabled shared={false} visible={false} />,
    );
    view.rerender(
      <AssistantChat key="a-personal" enabled shared={false} visible />,
    );
    assert.ok(view.getByText("Verified session response"));
    fireEvent.change(view.getByLabelText("Ask about your finances"), {
      target: { value: "What if I increase that to $250?" },
    });
    fireEvent.click(view.getByRole("button", { name: "Send question" }));
    await waitFor(() => assert.equal(calls.length, 2));
    assert.deepEqual(calls[1].previousQuestions, ["Save $100 weekly"]);
    view.rerender(
      <AssistantChat key="b-personal" enabled shared={false} visible />,
    );
    assert.equal(view.queryByText("Verified session response"), null);
  } finally {
    globalThis.fetch = native;
  }
});
