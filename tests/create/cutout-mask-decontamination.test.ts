/**
 * Background-colour decontamination (D36's expanded list item: "background colour
 * decontamination" as its own verified step, not assumed to already happen inside a
 * segmentation model's own output — it doesn't; MODNet/BiRefNet/SlimSAM all return an alpha mask
 * only, never touching RGB, same as every existing manual mask. `applyMask` only ever changes
 * alpha (confirmed by reading it) — this is the real, separate, now-covered step.
 */
import { describe, expect, it } from "vitest";
import { decontaminateEdges, estimateRemovedBackgroundColor, fullMask, type Rgba } from "@/lib/create/cutout-mask";

function solidImage(width: number, height: number, r: number, g: number, b: number, a = 255): Rgba {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let p = 0; p < width * height; p++) { out[p * 4] = r; out[p * 4 + 1] = g; out[p * 4 + 2] = b; out[p * 4 + 3] = a; }
  return out;
}

describe("estimateRemovedBackgroundColor", () => {
  it("averages the colour of pixels the mask actually removed", () => {
    const img = solidImage(2, 1, 10, 20, 30);
    const mask = new Uint8Array([0, 255]); // first pixel removed, second kept
    expect(estimateRemovedBackgroundColor(img, mask)).toEqual({ r: 10, g: 20, b: 30 });
  });

  it("returns null when nothing was removed — nothing to estimate", () => {
    const img = solidImage(2, 1, 10, 20, 30);
    expect(estimateRemovedBackgroundColor(img, fullMask(2, 1))).toBeNull();
  });
});

describe("decontaminateEdges", () => {
  it("recovers the real foreground colour from a known linear blend, not just a cosmetic average", () => {
    // Build one 3x1 image: pixel 0 is pure removed background (red), pixel 2 is pure kept
    // foreground (blue), pixel 1 is a REAL 50/50 linear blend of the two (what a genuine
    // feathered/anti-aliased edge actually is) — the same formula a real camera's own
    // anti-aliasing or a feather pass produces: pixel = alpha*fg + (1-alpha)*bg.
    const bg = { r: 255, g: 0, b: 0 };
    const fg = { r: 0, g: 0, b: 255 };
    const alpha = 0.5;
    const blended = {
      r: Math.round(alpha * fg.r + (1 - alpha) * bg.r),
      g: Math.round(alpha * fg.g + (1 - alpha) * bg.g),
      b: Math.round(alpha * fg.b + (1 - alpha) * bg.b),
    };
    const img = new Uint8ClampedArray(3 * 4);
    img.set([bg.r, bg.g, bg.b, 255, blended.r, blended.g, blended.b, 128, fg.r, fg.g, fg.b, 255]);
    const mask = new Uint8Array([0, 128, 255]); // removed / semi-transparent edge / fully kept

    const result = decontaminateEdges(img, mask, 3, 1, bg);

    // The fully-removed and fully-kept pixels are untouched — decontamination only ever
    // touches the genuine edge band.
    expect([result[0], result[1], result[2]]).toEqual([bg.r, bg.g, bg.b]);
    expect([result[8], result[9], result[10]]).toEqual([fg.r, fg.g, fg.b]);

    // The real edge pixel's RGB is pulled MUCH closer to the true foreground (blue) than the
    // raw blended pixel was — the actual, measurable fringe-removal effect.
    const rawDistanceToFg = Math.hypot(blended.r - fg.r, blended.g - fg.g, blended.b - fg.b);
    const decontaminatedDistanceToFg = Math.hypot(result[4] - fg.r, result[5] - fg.g, result[6] - fg.b);
    expect(decontaminatedDistanceToFg).toBeLessThan(rawDistanceToFg * 0.3);
  });

  it("falls back to estimateRemovedBackgroundColor's own real estimate when no colour is supplied", () => {
    const img = solidImage(2, 1, 100, 100, 100);
    img.set([50, 60, 70, 128], 4); // make pixel 1 a real edge pixel, a different colour
    const mask = new Uint8Array([0, 128]);
    const result = decontaminateEdges(img, mask, 2, 1);
    // backgroundColor estimate = pixel 0's own colour (100,100,100) since it's the only removed
    // pixel; the edge pixel should move away from that estimate, not stay identical to the input.
    expect([result[4], result[5], result[6]]).not.toEqual([50, 60, 70]);
  });

  it("is a no-op when the mask removed nothing (no background to unmix against)", () => {
    const img = solidImage(2, 1, 10, 20, 30);
    const result = decontaminateEdges(img, fullMask(2, 1), 2, 1);
    expect(Array.from(result)).toEqual(Array.from(img));
  });
});
