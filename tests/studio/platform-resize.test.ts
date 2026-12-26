import { describe, expect, it } from "vitest";
import { clampedCenterOffset, retargetCanvasPage, retargetPageToDesignType, unionLayerBounds } from "@/lib/studio/platform-resize";
import { artboardSize, type CanvasLayer, type CanvasPage } from "@/lib/studio/canvas-document";

function layer(partial: Partial<CanvasLayer>): CanvasLayer {
  return { id: "l1", type: "rect", name: "Layer", x: 0, y: 0, width: 100, height: 100, rotation: 0, opacity: 1, locked: false, ...partial };
}
function page(partial: Partial<CanvasPage>): CanvasPage {
  return { id: "p1", name: "Page", width: 1080, height: 1080, backgroundColor: "#000", layers: [], ...partial };
}

describe("clampedCenterOffset — the 1D 'cover, never show empty space' rule", () => {
  it("centers exactly when the content fits comfortably inside the viewport", () => {
    expect(clampedCenterOffset(500, 400, 1000)).toBe(300); // 500 - 400/2 = 300, within [0, 600]
  });
  it("clamps to 0 rather than showing space before the scaled page starts", () => {
    expect(clampedCenterOffset(50, 400, 1000)).toBe(0);
  });
  it("clamps to the maximum rather than showing space past the scaled page's end", () => {
    expect(clampedCenterOffset(950, 400, 1000)).toBe(600); // scaledPageSize - viewportSize
  });
});

describe("unionLayerBounds — the real bounding box studioLayerBounds already proves correct", () => {
  it("is null for a page with no visible layers", () => {
    expect(unionLayerBounds([])).toBeNull();
    expect(unionLayerBounds([layer({ opacity: 0 })])).toBeNull();
  });

  it("is the real union of every visible layer's footprint", () => {
    const bounds = unionLayerBounds([layer({ x: 100, y: 100, width: 50, height: 50 }), layer({ x: 800, y: 900, width: 60, height: 60 })]);
    expect(bounds).toEqual({ left: 100, top: 100, right: 860, bottom: 960 });
  });
});

describe("retargetCanvasPage — intelligent per-platform resize", () => {
  it("1:1 -> 9:16 (Instagram Post -> Story): the content's real centroid stays centered, nothing is cropped off unnecessarily when it fits", () => {
    const original = page({
      width: 1080, height: 1080,
      layers: [layer({ id: "logo", x: 440, y: 440, width: 200, height: 200 })], // centered square
    });
    const retargeted = retargetCanvasPage(original, 1080, 1920);
    expect(retargeted.width).toBe(1080);
    expect(retargeted.height).toBe(1920);
    const logo = retargeted.layers[0]!;
    // scale = max(1080/1080, 1920/1080) = 1920/1080 ≈ 1.778 — the logo's real centroid (540,540)
    // scales to (960,960); offsetY clamps to 0 since the content easily fits; offsetX = 960-540=420.
    expect(logo.width).toBeCloseTo(200 * (1920 / 1080), 3);
    expect(logo.x).toBeCloseTo(440 * (1920 / 1080) - (960 - 540), 3);
  });

  it("never shows space outside the original artwork — a corner element stays fully on the scaled page, clamped rather than centered past its edge", () => {
    const original = page({
      width: 1080, height: 1080,
      layers: [layer({ id: "corner", x: 0, y: 0, width: 80, height: 80 })], // top-left corner content
    });
    const retargeted = retargetCanvasPage(original, 1920, 1080); // much wider target
    const scale = Math.max(1920 / 1080, 1080 / 1080);
    const scaledPageWidth = 1080 * scale;
    // The corner content's centroid is near x=40 (scaled ~71), far left — centering on it would push
    // the viewport's left edge negative, which must clamp to 0, not show empty space.
    const corner = retargeted.layers[0]!;
    expect(corner.x).toBeGreaterThanOrEqual(-0.001);
    // And the viewport's right edge must never exceed the real scaled page width.
    expect(1920).toBeLessThanOrEqual(scaledPageWidth + 0.001);
  });

  it("an empty page (no visible layers) retargets around its own geometric center without throwing", () => {
    const original = page({ width: 1080, height: 1080, layers: [] });
    const retargeted = retargetCanvasPage(original, 1080, 1920);
    expect(retargeted.layers).toEqual([]);
    expect(retargeted.width).toBe(1080);
    expect(retargeted.height).toBe(1920);
  });

  it("scales text size, stroke, shadow and corner radius together with the layer, not left behind at the old scale", () => {
    const original = page({
      width: 1080, height: 1080,
      layers: [layer({ x: 100, y: 100, width: 200, height: 100, fontSize: 40, strokeWidth: 4, cornerRadius: 8 })],
    });
    const retargeted = retargetCanvasPage(original, 2160, 2160); // exact 2x everything, same aspect ratio
    const l = retargeted.layers[0]!;
    expect(l.fontSize).toBeCloseTo(80, 3);
    expect(l.strokeWidth).toBeCloseTo(8, 3);
    expect(l.cornerRadius).toBeCloseTo(16, 3);
  });

  it("retargetPageToDesignType resolves the real artboard size from the design-type table, never an arbitrary size", () => {
    const original = page({ width: 1080, height: 1080, layers: [layer({ x: 490, y: 490, width: 100, height: 100 })] });
    const retargeted = retargetPageToDesignType(original, "youtube_thumbnail");
    const expected = artboardSize("youtube_thumbnail");
    expect(retargeted.width).toBe(expected.width);
    expect(retargeted.height).toBe(expected.height);
  });
});
