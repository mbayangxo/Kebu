// @vitest-environment jsdom
/**
 * Real, rendered-DOM coverage for KcdParallaxControls' "Ask Yandé" flow —
 * this component had no test exercising it before this batch. Verifies the
 * client correctly adapts to the shared Yandé creative-tool interface's new
 * contract (the server now returns the already-merged-and-validated
 * `parallax` settings, not a raw patch — see
 * docs/KEBU_YANDE_CREATIVE_TOOL_ACCESS_AUDIT.md §1).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { defaultNativeParallax, type KcdNode, type NodeId, type Op, type PageId } from "@/lib/creative-core";
import { KcdParallaxControls } from "@/app/components/create/kcd/parallax-controls";

afterEach(cleanup);

const node: KcdNode = { id: "node-1" as NodeId, version: 1, type: "text", typeVersion: 1, pageId: "page-1" as PageId, parentId: null, orderKey: "a0", props: {}, overrides: {}, parallax: { ...defaultNativeParallax, ySpeed: 0.5 } };

function renderControls() {
  const submit = vi.fn((_label: string, ops: () => Op[]) => ops());
  const { container } = render(<KcdParallaxControls node={node} device="desktop" submit={submit} />);
  return { submit, container };
}

describe("KcdParallaxControls — Ask Yandé", () => {
  it("applies the server's already-merged-and-validated parallax settings directly via the real setParallax op, with no separate client-side merge", async () => {
    const merged = { ...defaultNativeParallax, ySpeed: 1.2, easing: "in-out-quad" as const };
    const transport = vi.fn(async () => new Response(JSON.stringify({ parallax: merged }), { status: 200 }));
    vi.stubGlobal("fetch", transport);
    const user = userEvent.setup();
    const { submit } = renderControls();
    await user.click(screen.getByText("Parallax & scroll choreography"));
    await user.type(screen.getByLabelText("Ask Yandé to adjust this element's parallax"), "drift faster");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(submit).toHaveBeenCalled());
    const ops = submit.mock.calls[0][1]();
    expect(ops).toEqual([{ op: "setParallax", id: "node-1", value: merged }]);
    await screen.findByText("Applied Yande's suggestion.");
    vi.unstubAllGlobals();
  });

  it("shows the honest 'wasn't sure' message, and never calls submit, when the merged result equals the current settings (a real no-op check against the server's own response, not a second validation)", async () => {
    const current = node.parallax;
    const transport = vi.fn(async () => new Response(JSON.stringify({ parallax: current }), { status: 200 }));
    vi.stubGlobal("fetch", transport);
    const user = userEvent.setup();
    const { submit } = renderControls();
    await user.click(screen.getByText("Parallax & scroll choreography"));
    await user.type(screen.getByLabelText("Ask Yandé to adjust this element's parallax"), "do nothing in particular");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("Yande wasn't sure what to change — try being more specific.");
    expect(submit).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("surfaces the server's specific error (e.g. an invalid merge) rather than a generic message", async () => {
    const transport = vi.fn(async () => new Response(JSON.stringify({ error: "That change would be an invalid parallax setting." }), { status: 422 }));
    vi.stubGlobal("fetch", transport);
    const user = userEvent.setup();
    const { submit } = renderControls();
    await user.click(screen.getByText("Parallax & scroll choreography"));
    await user.type(screen.getByLabelText("Ask Yandé to adjust this element's parallax"), "make it absurd");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("That change would be an invalid parallax setting.");
    expect(submit).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
