// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { sectionCopy } from "@/lib/create/kcd-section-copy";
import { StudioImport, ReuseSection } from "@/app/components/create/kcd/studio-import";
import { applyTransaction, expectFor, type Op } from "@/lib/creative-core";
import { builderRegistry } from "@/lib/create/kcd-adapter";
import { kcdFromCanvasDocument } from "@/lib/create/kcd-canvas-translator";
import { canvasLayerSchema, emptyCanvasDocument } from "@/lib/studio/canvas-document";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function setup(owner: string) {
  const canvas = emptyCanvasDocument({ width: 800, height: 800 });
  const target = kcdFromCanvasDocument(canvas).document;
  canvas.pages[0].layers = [canvasLayerSchema.parse({
    id: "title", type: "text", text: "Headline", x: 50, y: 20, width: 200, height: 50,
  })];
  const design = { id: "a", title: "Poster", business_id: "business", accessRole: "owner" };
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(Response.json({ designs: [design, { ...design, id: "b", business_id: null, title: "Private" }] }))
    .mockResolvedValueOnce(Response.json({ design: { ...design, canvas, owner_id: owner }, userId: "owner" })));
  const submit = vi.fn(async (label: string, ops: Op[]) => ({ label, ops }));
  render(<StudioImport target={target} pageId={target.pages[0].id} businessId="business" submit={submit} />);
  return { target, submit, user: userEvent.setup() };
}

it("reviews a Studio design then appends an undoable native section", async () => {
  const { target, submit, user } = setup("owner");
  await user.click(screen.getByText("Import from Studio"));
  await user.click(await screen.findByText("Review Poster"));
  expect(screen.queryByText("Review Private")).toBeNull();
  expect(submit).not.toHaveBeenCalled();
  await user.click(await screen.findByText("Add page as section"));
  const [label, ops] = submit.mock.calls[0];
  const applied = applyTransaction(target, { label, ops, origin: "user", txId: crypto.randomUUID(), expect: expectFor(target, ops) }, builderRegistry);
  if (!applied.ok) throw new Error(JSON.stringify(applied));
  expect(Object.values(applied.document.nodes).some(node => node.props.text === "Headline")).toBe(true);
  const undone = applyTransaction(applied.document, { label, ops: applied.inverse, origin: "user", txId: crypto.randomUUID(), expect: expectFor(applied.document, applied.inverse) }, builderRegistry);
  if (!undone.ok) throw new Error(JSON.stringify(undone));
  expect(undone.document.nodes).toEqual(target.nodes);
});

it("refuses a design whose ownership changed during selection", async () => {
  const { user, submit } = setup("different");
  await user.click(screen.getByText("Import from Studio"));
  await user.click(await screen.findByText("Review Poster"));
  await screen.findByText(/Choose your own design/);
  expect(submit).not.toHaveBeenCalled();
});

it("makes the shared cutout editor accessible for imported images and respects locked layers", async () => {
  const { KcdPrimitivePanel } = await import("@/app/components/create/kcd/primitive-panel");
  const canvas = emptyCanvasDocument({width: 900, height: 900});
  canvas.pages[0].layers = [canvasLayerSchema.parse({
    id: "photo", type: "image", x: 30, y: 30, width: 300, height: 300, imageUrl: "https://example.com/photo.png",
  })];
  const { document, layerNodeIds } = kcdFromCanvasDocument(canvas);
  const id = layerNodeIds.photo;
  const panel = <KcdPrimitivePanel document={document} pageId={document.pages[0].id} selectedId={id}
    device="desktop" onSelect={vi.fn()} onSubmit={vi.fn()} />;
  const view = render(panel);
  expect(screen.getByText("Cut out and refine image")).toBeEnabled();
  view.unmount();
  render(<KcdPrimitivePanel document={{ ...document, nodes: { ...document.nodes, [id]: { ...document.nodes[id], locked: true } } }}
    pageId={document.pages[0].id} selectedId={id} device="desktop" onSelect={vi.fn()} onSubmit={vi.fn()} />);
  expect(screen.getByText("Cut out and refine image")).toBeDisabled();
});

it("reuses a native section across pages with fresh identities and independent edits", async () => {
  const canvas = emptyCanvasDocument({ width: 800, height: 800 });
  canvas.pages[0].layers = [canvasLayerSchema.parse({
    id: "title", type: "text", text: "Original", x: 50, y: 20, width: 200, height: 50,
  })];
  const { document: target, layerNodeIds } = kcdFromCanvasDocument(canvas);
  const pageId = crypto.randomUUID() as typeof target.pages[number]["id"];
  target.pages.push({ ...target.pages[0], id: pageId, title: "Next", slug: "next", orderKey: "W" });
  const rootId = target.nodes[layerNodeIds.title].parentId!;
  const submit = vi.fn(async (label: string, ops: Op[]) => ({ label, ops }));
  const user = userEvent.setup();
  render(<ReuseSection target={target} pageId={pageId} submit={submit} />);
  await user.selectOptions(screen.getByLabelText("Source section"), rootId);
  await user.click(screen.getByText("Add editable copy"));
  const [label, ops] = submit.mock.calls[0];
  const applied = applyTransaction(target, { label, ops, origin: "user", txId: crypto.randomUUID(), expect: expectFor(target, ops) }, builderRegistry);
  if (!applied.ok) throw new Error(JSON.stringify(applied));
  const copies = Object.values(applied.document.nodes).filter(n => n.pageId === pageId);
  expect(copies).toHaveLength(2);
  const title = copies.find(n => n.props.text === "Original")!;
  expect(title.parentId).toBe(copies.find(n => n.type === "section")!.id);
  expect(title.parentId).not.toBe(rootId);
  title.props.text = "Edited";
  expect(applied.document.nodes[layerNodeIds.title].props.text).toBe("Original");
  const next = sectionCopy(applied.document, pageId, applied.document, rootId);
  expect(next.nodes.every(n => !applied.document.nodes[n.id])).toBe(true);
  expect(next.nodes[0].orderKey > applied.document.nodes[title.parentId!].orderKey).toBe(true);
  expect(() => sectionCopy(target, pageId, target, layerNodeIds.title)).toThrow(/native section/);
});
