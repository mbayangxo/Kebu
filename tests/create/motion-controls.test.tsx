// @vitest-environment jsdom
/**
 * Real, rendered-DOM coverage for KcdMotionControls' "Ask Yandé" flow — the next D32 slice after
 * Creative Director's board-creation workflow reached an honestly-scoped stopping point. Mirrors
 * tests/create/interaction-action-controls.test.tsx's own shape.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PAGE_A, node, uuidFor } from "../creative-core/helpers";
import type { KcdNode, NodeId, Op } from "@/lib/creative-core";
import { KcdMotionControls } from "@/app/components/create/kcd/motion-controls";

afterEach(cleanup);

function renderControls(selected: KcdNode) {
  const submit = vi.fn((_label: string, ops: () => Op[]) => ops());
  render(<KcdMotionControls node={selected} device="desktop" submit={submit} />);
  return { submit };
}

describe("KcdMotionControls — Ask Yandé", () => {
  it("applies the server's already-merged-and-validated motion settings directly via the real setMotion op", async () => {
    const selected = node({ id: uuidFor(1, 0xbb) as NodeId, type: "text", pageId: PAGE_A, parentId: null, orderKey: "a0" });
    const suggested = { version: 1, preset: "zoom", trigger: "enter", duration: 900, delay: 0, distance: 24, easing: "ease-in-out", enabled: true };
    const transport = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      expect(body.instruction).toBe("zoom in slower");
      // Ledger D58's narrow fix: the real node type is sent so the server can ground
      // kinetic/stagger against it (lib/yande/motion-edit.ts's MotionEditState).
      expect(body.nodeType).toBe("text");
      return new Response(JSON.stringify({ motion: suggested }), { status: 200 });
    });
    vi.stubGlobal("fetch", transport);
    const user = userEvent.setup();
    const { submit } = renderControls(selected);
    await user.type(screen.getByLabelText("Ask Yandé to adjust this element's animation"), "zoom in slower");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(submit).toHaveBeenCalled());
    expect(submit.mock.calls[0][1]()).toEqual([{ op: "setMotion", id: selected.id, value: suggested }]);
    await screen.findByText("Applied Yande's suggestion.");
    vi.unstubAllGlobals();
  });

  it("shows the honest 'wasn't sure' message, and never calls submit, when the merged result equals the current (default) motion", async () => {
    const selected = node({ id: uuidFor(1, 0xbb) as NodeId, type: "text", pageId: PAGE_A, parentId: null, orderKey: "a0" });
    // No motion set yet — the component's own default is {version:1,preset:"fade",trigger:"enter",duration:500,delay:0,distance:24,easing:"ease-out",enabled:true}.
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ motion: { version: 1, preset: "fade", trigger: "enter", duration: 500, delay: 0, distance: 24, easing: "ease-out", enabled: true } }), { status: 200 })));
    const user = userEvent.setup();
    const { submit } = renderControls(selected);
    await user.type(screen.getByLabelText("Ask Yandé to adjust this element's animation"), "do nothing in particular");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("Yande wasn't sure what to change — try being more specific.");
    expect(submit).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("surfaces the server's specific error rather than a generic message", async () => {
    const selected = node({ id: uuidFor(1, 0xbb) as NodeId, type: "text", pageId: PAGE_A, parentId: null, orderKey: "a0" });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "That change would be an invalid animation setting." }), { status: 422 })));
    const user = userEvent.setup();
    const { submit } = renderControls(selected);
    await user.type(screen.getByLabelText("Ask Yandé to adjust this element's animation"), "something impossible");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("That change would be an invalid animation setting.");
    expect(submit).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("sends the real node type for a non-text element too, so the server can refuse kinetic/stagger for it", async () => {
    const selected = node({ id: uuidFor(1, 0xcc) as NodeId, type: "shape", pageId: PAGE_A, parentId: null, orderKey: "a0" });
    const transport = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string);
      expect(body.nodeType).toBe("shape");
      return new Response(JSON.stringify({ error: "Kinetic typography and stagger only apply to text elements." }), { status: 422 });
    });
    vi.stubGlobal("fetch", transport);
    const user = userEvent.setup();
    renderControls(selected);
    await user.type(screen.getByLabelText("Ask Yandé to adjust this element's animation"), "stagger it letter by letter");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("Kinetic typography and stagger only apply to text elements.");
    expect(transport).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});
