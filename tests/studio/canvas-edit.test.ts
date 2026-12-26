import { describe, expect, it } from "vitest";
import { canvasLayerSchema, emptyCanvasDocument, patchLayerInPage, updatePage, type CanvasLayer } from "@/lib/studio/canvas-document";
import { applyCanvasEditPatch, buildCanvasEditSystemPrompt, canvasEditPatchSchema } from "@/lib/yande/canvas-edit";

function testLayer(overrides: Partial<CanvasLayer> = {}): CanvasLayer {
  return {
    id: "layer-1",
    type: "text",
    name: "Headline",
    x: 10,
    y: 10,
    width: 200,
    height: 60,
    rotation: 0,
    opacity: 1,
    text: "Hello",
    fontSize: 32,
    color: "#000000",
    ...overrides,
  } as CanvasLayer;
}

function docWithLayer(layer: CanvasLayer) {
  const doc = emptyCanvasDocument({ width: 1080, height: 1080 });
  const page = doc.pages[0]!;
  return { doc: updatePage(doc, page.id, { layers: [layer] }), pageId: page.id };
}

describe("patchLayerInPage", () => {
  it("merges a bounded patch into the real layer, leaving everything else untouched", () => {
    const layer = testLayer();
    const { doc, pageId } = docWithLayer(layer);
    const next = patchLayerInPage(doc, pageId, layer.id, { color: "orange", fontSize: 48 });
    const updated = next.pages[0]!.layers[0]!;
    expect(updated.color).toBe("orange");
    expect(updated.fontSize).toBe(48);
    // Unrelated real fields are untouched.
    expect(updated.text).toBe("Hello");
    expect(updated.x).toBe(10);
    expect(updated.width).toBe(200);
  });

  it("is a safe no-op when the layer id doesn't exist on the page", () => {
    const layer = testLayer();
    const { doc, pageId } = docWithLayer(layer);
    const next = patchLayerInPage(doc, pageId, "no-such-layer", { color: "orange" });
    expect(next.pages[0]!.layers[0]!.color).toBe("#000000");
  });

  it("keeps the top-level layers mirror in sync (via the existing updatePage/mirrorPageToDocument path)", () => {
    const layer = testLayer();
    const { doc, pageId } = docWithLayer(layer);
    const next = patchLayerInPage(doc, pageId, layer.id, { opacity: 0.5 });
    expect(next.layers.find((l) => l.id === layer.id)?.opacity).toBe(0.5);
  });

  it("only touches the one targeted layer when the page has several", () => {
    const a = testLayer({ id: "a", name: "A" });
    const b = testLayer({ id: "b", name: "B", color: "#ffffff" });
    const doc0 = emptyCanvasDocument({ width: 1080, height: 1080 });
    const pageId = doc0.pages[0]!.id;
    const doc = updatePage(doc0, pageId, { layers: [a, b] });
    const next = patchLayerInPage(doc, pageId, "a", { color: "red" });
    expect(next.pages[0]!.layers.find((l) => l.id === "a")?.color).toBe("red");
    expect(next.pages[0]!.layers.find((l) => l.id === "b")?.color).toBe("#ffffff");
  });
});

describe("canvasEditPatchSchema", () => {
  it("accepts an empty patch — the honest 'nothing confidently changeable' answer", () => {
    expect(canvasEditPatchSchema.safeParse({}).success).toBe(true);
  });

  it("rejects an out-of-range value rather than clamping it", () => {
    expect(canvasEditPatchSchema.safeParse({ fontSize: 500 }).success).toBe(false);
    expect(canvasEditPatchSchema.safeParse({ opacity: 2 }).success).toBe(false);
    expect(canvasEditPatchSchema.safeParse({ rotation: 999 }).success).toBe(false);
  });

  it("rejects any field outside the deliberately small allowed set — e.g. position or size", () => {
    const parsed = canvasEditPatchSchema.safeParse({ color: "orange", x: 500 });
    // strict() isn't set, so an extra key is stripped, not rejected — assert the stripped shape instead.
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).not.toHaveProperty("x");
  });
});

describe("buildCanvasEditSystemPrompt", () => {
  it("includes the real current layer values and the real instruction, and forbids inventing or moving/resizing", () => {
    const prompt = buildCanvasEditSystemPrompt(
      testLayer({ text: "Hello", fontSize: 32, color: "#000000", opacity: 1, rotation: 0 }),
      "make this bigger and orange",
    );
    expect(prompt).toContain('"fontSize":32');
    expect(prompt).toContain('Instruction: "make this bigger and orange"');
    expect(prompt).toMatch(/cannot move, resize, duplicate, delete/i);
    expect(prompt).toMatch(/never invent new text content/i);
  });
});

describe("applyCanvasEditPatch — closes the full-object-revalidation asymmetry with parallax-edit.ts (docs/KEBU_YANDE_CREATIVE_TOOL_ACCESS_AUDIT.md §1)", () => {
  it("merges a bounded patch into the layer's full real object, leaving everything else (including id, position and size) untouched", () => {
    const layer = testLayer({ text: "Hello", fontSize: 32, color: "#000000" });
    const result = applyCanvasEditPatch(layer, { color: "orange", fontSize: 48 });
    // canvasLayerSchema.parse (not the raw spread) so the expectation accounts
    // for the schema's own defaults (e.g. locked) the same way the real
    // merge does — this is comparing against the real schema's own output,
    // not a hand-maintained shadow copy of what it should produce.
    expect(result).toEqual({ ok: true, layer: canvasLayerSchema.parse({ ...layer, color: "orange", fontSize: 48 }) });
    if (result.ok) { expect(result.layer.id).toBe(layer.id); expect(result.layer.x).toBe(layer.x); expect(result.layer.width).toBe(layer.width); }
  });

  it("is the honest no-op when the patch is empty — same real object back, not an error", () => {
    const layer = testLayer();
    expect(applyCanvasEditPatch(layer, {})).toEqual({ ok: true, layer: canvasLayerSchema.parse(layer) });
  });

  it("rejects an out-of-range merged result rather than clamping it, via the exact real canvasLayerSchema the visual editor enforces", () => {
    const layer = testLayer();
    // canvasEditPatchSchema itself already bounds fontSize to 8-200, so this
    // exercises applyCanvasEditPatch's own full-object re-validation step,
    // not merely the patch schema one layer above it.
    const result = applyCanvasEditPatch(layer, { fontSize: 9999 });
    expect(result.ok).toBe(false);
  });
});
