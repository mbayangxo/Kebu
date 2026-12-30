// @vitest-environment jsdom
/**
 * Real, rendered-DOM coverage for KcdRichTextControls' "Ask Yandé" flow — mirrors
 * tests/create/interaction-action-controls.test.tsx's and motion-controls.test.tsx's own shape.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PAGE_A, node, uuidFor } from "../creative-core/helpers";
import type { KcdNode, NodeId, Op } from "@/lib/creative-core";
import { KcdRichTextControls } from "@/app/components/create/kcd/rich-text-controls";

afterEach(cleanup);

function textNode(id: NodeId, text: string, runs?: unknown) {
  return node({ id, type: "text", pageId: PAGE_A, parentId: null, orderKey: "a0", props: { text, ...(runs ? { runs } : {}) } });
}

function renderControls(selected: KcdNode, values: Record<string, unknown>) {
  const submit = vi.fn((_label: string, make: () => Op[]) => make());
  render(<KcdRichTextControls node={selected} device="desktop" values={values} submit={submit} />);
  return { submit };
}

describe("KcdRichTextControls — Ask Yandé", () => {
  it("applies the server's already-merged-and-validated runs directly, grounded in the real current text", async () => {
    const selected = textNode(uuidFor(1, 0xcc) as NodeId, "Free shipping today");
    const suggestedRuns = [{ text: "Free " }, { text: "shipping", bold: true }, { text: " today" }];
    const transport = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      expect(body.text).toBe("Free shipping today");
      expect(body.instruction).toBe("make shipping bold");
      return new Response(JSON.stringify({ runs: suggestedRuns }), { status: 200 });
    });
    vi.stubGlobal("fetch", transport);
    const user = userEvent.setup();
    const { submit } = renderControls(selected, { text: "Free shipping today" });
    await user.type(screen.getByLabelText("Ask Yandé to format a word or phrase in this text"), "make shipping bold");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(submit).toHaveBeenCalled());
    await screen.findByText("Applied Yande's suggestion.");
    vi.unstubAllGlobals();
  });

  it("is disabled while there is an uncommitted draft text edit, so offsets stay grounded in what the server was actually sent", async () => {
    const selected = textNode(uuidFor(1, 0xcc) as NodeId, "Free shipping today");
    const user = userEvent.setup();
    renderControls(selected, { text: "Free shipping today" });
    await user.type(screen.getByLabelText("Text"), "!");
    await user.type(screen.getByLabelText("Ask Yandé to format a word or phrase in this text"), "make shipping bold");
    expect(screen.getByRole("button", { name: "Ask" })).toBeDisabled();
    await screen.findByText("Finish editing the text before asking Yandé to format it.");
  });

  it("shows the honest 'wasn't sure' message, and never calls submit, when the merged result equals the current (absent) runs", async () => {
    const selected = textNode(uuidFor(1, 0xcc) as NodeId, "Free shipping today");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ runs: null }), { status: 200 })));
    const user = userEvent.setup();
    const { submit } = renderControls(selected, { text: "Free shipping today" });
    await user.type(screen.getByLabelText("Ask Yandé to format a word or phrase in this text"), "do nothing in particular");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("Yande wasn't sure what to format — try being more specific.");
    expect(submit).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("surfaces the server's specific error (a hallucinated match) rather than a generic message", async () => {
    const selected = textNode(uuidFor(1, 0xcc) as NodeId, "Free shipping today");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Yandé tried to format \"free trial\", which doesn't appear in this element's real text." }), { status: 422 })));
    const user = userEvent.setup();
    const { submit } = renderControls(selected, { text: "Free shipping today" });
    await user.type(screen.getByLabelText("Ask Yandé to format a word or phrase in this text"), "make 'free trial' bold");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("Yandé tried to format \"free trial\", which doesn't appear in this element's real text.");
    expect(submit).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
