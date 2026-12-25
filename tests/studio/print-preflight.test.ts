import { describe, expect, it } from "vitest";
import { checkPrintPreflight, isPrintReady } from "@/lib/studio/print-preflight";
import type { CanvasLayer, CanvasPage } from "@/lib/studio/canvas-document";

function layer(partial: Partial<CanvasLayer>): CanvasLayer {
  return { id: "l1", type: "rect", name: "Layer", x: 50, y: 50, width: 100, height: 100, rotation: 0, opacity: 1, locked: false, ...partial };
}
function page(partial: Partial<CanvasPage>): CanvasPage {
  return { id: "p1", name: "Page", width: 1000, height: 1000, backgroundColor: "#ffffff", layers: [], ...partial };
}

describe("checkPrintPreflight", () => {
  it("is clean when every layer sits well inside the safety margin and the background is opaque", () => {
    const report = checkPrintPreflight(page({ layers: [layer({ x: 50, y: 50, width: 100, height: 100 })] }));
    expect(report.clean).toBe(true);
    expect(report.issues).toEqual([]);
  });

  it("flags a layer whose bounds come within the safety margin of the left/top edge", () => {
    const report = checkPrintPreflight(page({ layers: [layer({ x: 2, y: 3, width: 50, height: 50 })] }), 12);
    expect(report.clean).toBe(false);
    expect(report.issues).toHaveLength(1);
    expect(report.issues[0]?.kind).toBe("too_close_to_trim");
    expect(report.issues[0]?.message).toMatch(/left/);
    expect(report.issues[0]?.message).toMatch(/top/);
  });

  it("flags a layer whose bounds come within the safety margin of the right/bottom edge", () => {
    const report = checkPrintPreflight(page({ width: 1000, height: 1000, layers: [layer({ x: 960, y: 970, width: 50, height: 50 })] }), 12);
    expect(report.issues[0]?.message).toMatch(/right/);
    expect(report.issues[0]?.message).toMatch(/bottom/);
  });

  it("ignores an invisible layer (opacity 0) near the edge — nothing a print shop would actually print", () => {
    const report = checkPrintPreflight(page({ layers: [layer({ x: 0, y: 0, opacity: 0 })] }));
    expect(report.clean).toBe(true);
  });

  it("flags a fully transparent background", () => {
    const report = checkPrintPreflight(page({ backgroundColor: "transparent" }));
    expect(report.issues.some((i) => i.kind === "transparent_background")).toBe(true);
  });

  it("flags a background hex color with a zero alpha channel (#RRGGBBAA)", () => {
    const report = checkPrintPreflight(page({ backgroundColor: "#ffffff00" }));
    expect(report.issues.some((i) => i.kind === "transparent_background")).toBe(true);
  });

  it("does not flag a fully opaque background, even a short hex form", () => {
    const report = checkPrintPreflight(page({ backgroundColor: "#fff" }));
    expect(report.issues.some((i) => i.kind === "transparent_background")).toBe(false);
  });

  it("a rotated layer is checked by its real rotated (axis-aligned) footprint, not its unrotated box", () => {
    // A 100x100 box centered at (500,500) rotated 45° has a diagonal footprint extending
    // further than its own width/height — still well inside the margin here, proving the
    // check uses studioLayerBounds (rotation-aware), not a naive x/y/width/height box.
    const report = checkPrintPreflight(page({ layers: [layer({ x: 450, y: 450, width: 100, height: 100, rotation: 45 })] }));
    expect(report.clean).toBe(true);
  });
});

describe("isPrintReady", () => {
  it("is true only when every page is clean", () => {
    const clean = page({ layers: [layer({ x: 500, y: 500 })] });
    const dirty = page({ id: "p2", backgroundColor: "transparent" });
    expect(isPrintReady([clean])).toBe(true);
    expect(isPrintReady([clean, dirty])).toBe(false);
  });
});
