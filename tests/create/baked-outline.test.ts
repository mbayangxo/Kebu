/**
 * D79's real finding: Silhouette Outline only ever existed as a live SVG filter on the
 * May Lècor hero's own layers — a real customer following Cutout Studio's documented
 * path (D77) had no discoverable, portable way to put an outline on their own cutout.
 * This exercises the baked (pixel-level, saved-into-the-PNG) version built to close
 * that gap, against a synthetic shape with a known, hand-computable answer — not a
 * photo, so the expected ring geometry is unambiguous.
 */
import { describe, expect, it } from "vitest";
import { applyBakedOutline, bakedOutlinePadding, DEFAULT_BAKED_OUTLINE_STYLE, type BakedOutlineStyle } from "@/lib/create/baked-outline";

const SIZE = 40;
const SQUARE = { x0: 15, y0: 15, x1: 24, y1: 24 }; // a 10x10 opaque square, centered

function makeSquare(): Uint8ClampedArray {
  const px = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * 4;
      const inside = x >= SQUARE.x0 && x <= SQUARE.x1 && y >= SQUARE.y0 && y <= SQUARE.y1;
      px[i] = 10; px[i + 1] = 20; px[i + 2] = 200; px[i + 3] = inside ? 255 : 0;
    }
  }
  return px;
}

function alphaAt(px: Uint8ClampedArray, x: number, y: number): number {
  return px[(y * SIZE + x) * 4 + 3];
}
function rgbAt(px: Uint8ClampedArray, x: number, y: number): [number, number, number] {
  const i = (y * SIZE + x) * 4;
  return [px[i], px[i + 1], px[i + 2]];
}

describe("applyBakedOutline", () => {
  it("disabled or zero width returns an unmodified copy, not the same reference", () => {
    const src = makeSquare();
    const out = applyBakedOutline(src, SIZE, SIZE, { ...DEFAULT_BAKED_OUTLINE_STYLE, enabled: false });
    expect(out).not.toBe(src);
    expect(Array.from(out)).toEqual(Array.from(src));
    const out2 = applyBakedOutline(src, SIZE, SIZE, { ...DEFAULT_BAKED_OUTLINE_STYLE, enabled: true, width: 0 });
    expect(Array.from(out2)).toEqual(Array.from(src));
  });

  it("never touches the subject's own opaque pixels", () => {
    const src = makeSquare();
    const style: BakedOutlineStyle = { enabled: true, color: "#00ff00", width: 5, pattern: "solid" };
    const out = applyBakedOutline(src, SIZE, SIZE, style);
    for (let y = SQUARE.y0; y <= SQUARE.y1; y++) {
      for (let x = SQUARE.x0; x <= SQUARE.x1; x++) {
        expect(rgbAt(out, x, y)).toEqual(rgbAt(src, x, y));
        expect(alphaAt(out, x, y)).toBe(255);
      }
    }
  });

  it("a solid outline paints a real ring of the configured color, roughly `width` px out, and nothing further", () => {
    const src = makeSquare();
    const style: BakedOutlineStyle = { enabled: true, color: "#00ff00", width: 5, pattern: "solid" };
    const out = applyBakedOutline(src, SIZE, SIZE, style);
    // Directly left of the square's left edge (x0=15), 2px out: well inside the 5px ring.
    const midY = Math.round((SQUARE.y0 + SQUARE.y1) / 2);
    const ring = rgbAt(out, SQUARE.x0 - 2, midY);
    expect(ring[1]).toBeGreaterThan(200); // green channel dominant
    expect(alphaAt(out, SQUARE.x0 - 2, midY)).toBeGreaterThan(200);
    // Far outside the ring (15px out, ring width is only 5): must stay fully transparent.
    expect(alphaAt(out, SQUARE.x0 - 15, midY)).toBe(0);
  });

  it("a wider outline reaches further out than a narrower one", () => {
    const src = makeSquare();
    const narrow = applyBakedOutline(src, SIZE, SIZE, { enabled: true, color: "#00ff00", width: 2, pattern: "solid" });
    const wide = applyBakedOutline(src, SIZE, SIZE, { enabled: true, color: "#00ff00", width: 8, pattern: "solid" });
    const probeX = SQUARE.x0 - 6, probeY = Math.round((SQUARE.y0 + SQUARE.y1) / 2);
    expect(alphaAt(narrow, probeX, probeY)).toBe(0);
    expect(alphaAt(wide, probeX, probeY)).toBeGreaterThan(0);
  });

  it("zigzag reaches further than the base width at least somewhere along the edge (a real perturbation, not a no-op)", () => {
    const src = makeSquare();
    const solid = applyBakedOutline(src, SIZE, SIZE, { enabled: true, color: "#00ff00", width: 4, pattern: "solid" });
    const zigzag = applyBakedOutline(src, SIZE, SIZE, { enabled: true, color: "#00ff00", width: 4, pattern: "zigzag" });
    let solidOpaqueCount = 0, zigzagOpaqueCount = 0;
    for (let i = 3; i < solid.length; i += 4) {
      if (solid[i] > 0) solidOpaqueCount++;
      if (zigzag[i] > 0) zigzagOpaqueCount++;
    }
    // The perturbed radius sometimes exceeds the base width and sometimes falls short of
    // it, so the ring's total opaque-pixel footprint should differ from the perfectly
    // uniform solid ring's footprint — proof the noise is actually doing something.
    expect(zigzagOpaqueCount).not.toBe(solidOpaqueCount);
  });

  it("bakedOutlinePadding grows with width and with the zigzag pattern, and is zero when disabled", () => {
    expect(bakedOutlinePadding({ enabled: false, color: "#fff", width: 10, pattern: "solid" })).toBe(0);
    const solidPad = bakedOutlinePadding({ enabled: true, color: "#fff", width: 10, pattern: "solid" });
    const zigzagPad = bakedOutlinePadding({ enabled: true, color: "#fff", width: 10, pattern: "zigzag" });
    expect(solidPad).toBeGreaterThanOrEqual(10);
    expect(zigzagPad).toBeGreaterThan(solidPad);
  });
});
