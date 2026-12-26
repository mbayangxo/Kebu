// @vitest-environment jsdom
/**
 * Real, rendered-DOM coverage for KcdInteractionActionControls' "Ask
 * Yandé" flow — this is the first genuinely NEW capability wired through
 * the shared Yandé creative-tool interface
 * (docs/KEBU_YANDE_CREATIVE_TOOL_ACCESS_AUDIT.md §12), so this component
 * had no "Ask Yandé" field at all before this batch. Mirrors
 * tests/create/parallax-controls.test.tsx's own shape.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PAGE_A, node, uuidFor } from "../creative-core/helpers";
import { emptyDocument } from "../creative-core/helpers";
import type { KcdNode, NodeId, Op } from "@/lib/creative-core";
import { KcdInteractionActionControls } from "@/app/components/create/kcd/interaction-action-controls";

afterEach(cleanup);

const target = node({ id: uuidFor(2, 0xaa) as NodeId, type: "section", pageId: PAGE_A, parentId: null, orderKey: "b0" });

function docWith(selected: KcdNode) {
  const doc = emptyDocument();
  doc.nodes = { [selected.id]: selected, [target.id]: target };
  return doc;
}

function renderControls(selected: KcdNode) {
  const submit = vi.fn((_label: string, ops: () => Op[]) => ops());
  render(<KcdInteractionActionControls node={selected} document={docWith(selected)} submit={submit} />);
  return { submit };
}

describe("KcdInteractionActionControls — Ask Yandé", () => {
  it("applies the server's already-merged-and-validated click action directly via the real setInteractionAction op, grounded in the real elements on the page", async () => {
    const selected = node({ id: uuidFor(1, 0xaa) as NodeId, type: "text", pageId: PAGE_A, parentId: null, orderKey: "a0" });
    const suggested = { version: 1, trigger: "click", action: "scroll-to", targetNodeId: target.id };
    const transport = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      expect(body.availableTargets).toEqual([{ id: target.id, type: "section" }]);
      return new Response(JSON.stringify({ interactionAction: suggested }), { status: 200 });
    });
    vi.stubGlobal("fetch", transport);
    const user = userEvent.setup();
    const { submit } = renderControls(selected);
    await user.type(screen.getByLabelText("Ask Yandé to adjust this element's click action"), "scroll to the section below");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(submit).toHaveBeenCalled());
    expect(submit.mock.calls[0][1]()).toEqual([{ op: "setInteractionAction", id: selected.id, value: suggested }]);
    await screen.findByText("Applied Yande's suggestion.");
    vi.unstubAllGlobals();
  });

  it("shows the honest 'wasn't sure' message, and never calls submit, when the merged result equals the current (absent) action", async () => {
    const selected = node({ id: uuidFor(1, 0xaa) as NodeId, type: "text", pageId: PAGE_A, parentId: null, orderKey: "a0" });
    // No click action set yet — the component's own default is {version:1,trigger:"click",action:"scroll-to"}.
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ interactionAction: { version: 1, trigger: "click", action: "scroll-to" } }), { status: 200 })));
    const user = userEvent.setup();
    const { submit } = renderControls(selected);
    await user.type(screen.getByLabelText("Ask Yandé to adjust this element's click action"), "do nothing in particular");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("Yande wasn't sure what to change — try being more specific.");
    expect(submit).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("surfaces the server's specific error (e.g. a hallucinated target) rather than a generic message", async () => {
    const selected = node({ id: uuidFor(1, 0xaa) as NodeId, type: "text", pageId: PAGE_A, parentId: null, orderKey: "a0" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "That target element no longer exists on this page." }), { status: 422 })));
    const user = userEvent.setup();
    const { submit } = renderControls(selected);
    await user.type(screen.getByLabelText("Ask Yandé to adjust this element's click action"), "scroll to a section that doesn't exist");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("That target element no longer exists on this page.");
    expect(submit).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
