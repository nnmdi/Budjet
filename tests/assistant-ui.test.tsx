import "./dom";
import React from "react";
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { render, fireEvent, waitFor, cleanup } from "@testing-library/react";
import AssistantChat from "../src/components/AssistantChat";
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
      view.getByRole("button", { name: "Summarize my finances this month" }),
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
