// @vitest-environment jsdom
/**
 * Real, rendered-DOM coverage for StudioYandeEdit — this component had no
 * test before this batch. Verifies the client sends the full real layer
 * (not a narrow subset) and applies the server's already-merged-and-
 * validated layer directly, with no separate client-side merge/validate
 * step of its own — see docs/KEBU_YANDE_CREATIVE_TOOL_ACCESS_AUDIT.md §1
 * for the asymmetry this closes.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { emptyCanvasDocument, updatePage, type CanvasLayer } from "@/lib/studio/canvas-document";
import { StudioYandeEdit } from "@/app/components/studio/studio-yande-edit";

afterEach(cleanup);

const layer: CanvasLayer = { id: "layer-1", type: "text", name: "Headline", x: 10, y: 10, width: 200, height: 60, rotation: 0, opacity: 1, locked: false, text: "Hello", fontSize: 32, color: "#000000" };

function docWithLayer() {
  const doc = emptyCanvasDocument({ width: 1080, height: 1080 });
  const pageId = doc.pages[0]!.id;
  return { doc: updatePage(doc, pageId, { layers: [layer] }), pageId };
}

describe("StudioYandeEdit — Ask Yandé", () => {
  it("sends the full real layer, and applies the server's already-merged-and-validated layer directly through the real patchLayerInPage commit path", async () => {
    const { doc, pageId } = docWithLayer();
    const merged = { ...layer, color: "orange", fontSize: 48 };
    const calls: { url: string; body: unknown }[] = [];
    const transport = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(init.body as string) });
      return new Response(JSON.stringify({ layer: merged }), { status: 200 });
    });
    vi.stubGlobal("fetch", transport);
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<StudioYandeEdit document={doc} activePageId={pageId} selectedLayerIds={[layer.id]} onChange={onChange} canEdit={true} />);
    await user.type(screen.getByPlaceholderText('Ask Yande to edit "Headline"…'), "make it bigger and orange");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(calls[0].body).toEqual({ instruction: "make it bigger and orange", layer });
    const next = onChange.mock.calls[0][0];
    expect(next.pages[0].layers[0]).toEqual(merged);
    await screen.findByText("Applied — undo if it's not what you meant.");
    vi.unstubAllGlobals();
  });

  it("shows the honest 'wasn't sure' message, and never calls onChange, when the merged result equals the current layer", async () => {
    const { doc, pageId } = docWithLayer();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ layer }), { status: 200 })));
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<StudioYandeEdit document={doc} activePageId={pageId} selectedLayerIds={[layer.id]} onChange={onChange} canEdit={true} />);
    await user.type(screen.getByPlaceholderText('Ask Yande to edit "Headline"…'), "do nothing in particular");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("Yande wasn't sure what to change — try being more specific.");
    expect(onChange).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("surfaces the server's specific error (e.g. an invalid merge) rather than a generic message", async () => {
    const { doc, pageId } = docWithLayer();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "That change would be an invalid layer setting." }), { status: 422 })));
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<StudioYandeEdit document={doc} activePageId={pageId} selectedLayerIds={[layer.id]} onChange={onChange} canEdit={true} />);
    await user.type(screen.getByPlaceholderText('Ask Yande to edit "Headline"…'), "make it absurd");
    await user.click(screen.getByRole("button", { name: "Ask" }));
    await screen.findByText("That change would be an invalid layer setting.");
    expect(onChange).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("renders nothing when editing is not allowed or more than one layer is selected", () => {
    const { doc, pageId } = docWithLayer();
    const { container, rerender } = render(<StudioYandeEdit document={doc} activePageId={pageId} selectedLayerIds={[layer.id]} onChange={vi.fn()} canEdit={false} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<StudioYandeEdit document={doc} activePageId={pageId} selectedLayerIds={[layer.id, "other"]} onChange={vi.fn()} canEdit={true} />);
    expect(container).toBeEmptyDOMElement();
  });
});
