import { describe, expect, it } from "vitest";
import { appendColorwayPages, generateColorwayPages } from "@/lib/studio/colorways";
import type { CanvasDocument, CanvasLayer, CanvasPage } from "@/lib/studio/canvas-document";

function layer(partial: Partial<CanvasLayer>): CanvasLayer {
  return { id: "l1", type: "rect", name: "Layer", x: 10, y: 20, width: 100, height: 100, rotation: 0, opacity: 1, locked: false, ...partial };
}
function page(partial: Partial<CanvasPage>): CanvasPage {
  return { id: "p1", name: "Jacket", width: 1080, height: 1080, backgroundColor: "#000", layers: [], ...partial };
}
function doc(pages: CanvasPage[]): CanvasDocument {
  return { version: 2, width: 1080, height: 1080, backgroundColor: "#000", layers: [], pages };
}

describe("generateColorwayPages", () => {
  it("creates one new page per swatch, each named '<page> — <swatch>'", () => {
    const p = page({ layers: [layer({ id: "body", fill: "#FF0000" })] });
    const pages = generateColorwayPages(p, ["body"], [{ name: "Forest", color: "#1B4332" }, { name: "Sand", color: "#C2A878" }]);
    expect(pages).toHaveLength(2);
    expect(pages[0]?.name).toBe("Jacket — Forest");
    expect(pages[1]?.name).toBe("Jacket — Sand");
  });

  it("recolors only the named layer ids, leaving other layers' fill untouched", () => {
    const p = page({ layers: [layer({ id: "body", fill: "#FF0000" }), layer({ id: "trim", fill: "#0000FF" })] });
    const [variant] = generateColorwayPages(p, ["body"], [{ name: "Forest", color: "#1B4332" }]);
    expect(variant!.layers).toHaveLength(2);
    expect(variant!.layers.some((l) => l.fill === "#1B4332")).toBe(true); // the recolored "body" layer
    expect(variant!.layers.some((l) => l.fill === "#0000FF")).toBe(true); // "trim" left untouched
    expect(variant!.layers.some((l) => l.fill === "#FF0000")).toBe(false); // the original "body" color is gone
  });

  it("recolors a text layer's text color, not just fill", () => {
    const p = page({ layers: [layer({ id: "label", type: "text", text: "SALE", color: "#000000", fill: undefined })] });
    const [variant] = generateColorwayPages(p, ["label"], [{ name: "Gold", color: "#D4AF37" }]);
    expect(variant!.layers[0]?.color).toBe("#D4AF37");
  });

  it("keeps the duplicated layer at the SAME position as the source — a colorway is a palette variant, not a relocated copy", () => {
    const p = page({ layers: [layer({ id: "body", x: 55, y: 77, fill: "#FF0000" })] });
    const [variant] = generateColorwayPages(p, ["body"], [{ name: "Forest", color: "#1B4332" }]);
    expect(variant!.layers[0]?.x).toBe(55);
    expect(variant!.layers[0]?.y).toBe(77);
  });

  it("gives each generated page a fresh, unique id, never reusing the source page's id", () => {
    const p = page({ id: "original-page", layers: [layer({ id: "body" })] });
    const pages = generateColorwayPages(p, ["body"], [{ name: "A", color: "#111111" }, { name: "B", color: "#222222" }]);
    expect(pages[0]?.id).not.toBe("original-page");
    expect(pages[1]?.id).not.toBe("original-page");
    expect(pages[0]?.id).not.toBe(pages[1]?.id);
  });

  it("silently ignores a layer id that no longer exists on the page, instead of throwing", () => {
    const p = page({ layers: [layer({ id: "body", fill: "#FF0000" })] });
    expect(() => generateColorwayPages(p, ["stale-id-that-doesnt-exist"], [{ name: "A", color: "#111111" }])).not.toThrow();
  });
});

describe("appendColorwayPages — respects the document's real 20-page cap", () => {
  it("appends every page when there's room", () => {
    const d = doc([page({ id: "p1" })]);
    const newPages = [page({ id: "p2" }), page({ id: "p3" })];
    const result = appendColorwayPages(d, newPages);
    expect(result.appended).toBe(2);
    expect(result.doc.pages).toHaveLength(3);
  });

  it("caps at 20 total pages and reports how many were actually appended, never silently dropping with no signal", () => {
    const existing = Array.from({ length: 18 }, (_, i) => page({ id: `existing-${i}` }));
    const d = doc(existing);
    const newPages = [page({ id: "n1" }), page({ id: "n2" }), page({ id: "n3" }), page({ id: "n4" })];
    const result = appendColorwayPages(d, newPages);
    expect(result.appended).toBe(2);
    expect(result.doc.pages).toHaveLength(20);
  });

  it("appends nothing and reports 0 when the document is already at the 20-page cap", () => {
    const existing = Array.from({ length: 20 }, (_, i) => page({ id: `existing-${i}` }));
    const d = doc(existing);
    const result = appendColorwayPages(d, [page({ id: "overflow" })]);
    expect(result.appended).toBe(0);
    expect(result.doc.pages).toHaveLength(20);
  });
});
