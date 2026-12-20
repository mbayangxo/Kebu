import { describe, expect, test } from "vitest";
import {
  applyMask, cropRgba, featherMask, floodRegion, fullMask, invertMask, keptShare,
  paintStroke, removePlainBackground, visibleBounds, wandSelect, workingSize,
} from "@/lib/create/cutout-mask";

type Px = [number, number, number, number?];
/** Builds an RGBA buffer from a painter callback. */
function image(width: number, height: number, paint: (x: number, y: number) => Px) {
  const img = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [r, g, b, a = 255] = paint(x, y);
    img.set([r, g, b, a], (y * width + x) * 4);
  }
  return img;
}
const PINK: Px = [246, 180, 205];
const SUBJECT: Px = [40, 30, 90];
/** 20×20 pink backdrop with a dark 8×8 subject at (6,6). */
const portrait = () => image(20, 20, (x, y) => (x >= 6 && x < 14 && y >= 6 && y < 14 ? SUBJECT : PINK));

describe("plain-background removal", () => {
  test("removes a backdrop connected to the edges and keeps the subject", () => {
    const mask = removePlainBackground(portrait(), 20, 20, 18);
    expect(mask[0]).toBe(0);
    expect(mask[10 * 20 + 10]).toBe(255);
    expect(keptShare(mask)).toBeCloseTo(64 / 400, 5);
  });

  test("keeps backdrop-colored areas enclosed by the subject (no colour-key holes)", () => {
    const img = image(20, 20, (x, y) => {
      if (x >= 9 && x < 11 && y >= 9 && y < 11) return PINK; // pink detail inside the subject
      return x >= 6 && x < 14 && y >= 6 && y < 14 ? SUBJECT : PINK;
    });
    const mask = removePlainBackground(img, 20, 20, 18);
    expect(mask[10 * 20 + 10]).toBe(255);
  });

  test("tolerates gentle backdrop gradients but stops at a strong subject edge", () => {
    const img = image(30, 10, (x, y) => (x >= 12 && x < 18 && y >= 2 && y < 8 ? [10, 10, 10] : [200 + Math.round(x / 3), 200, 200]));
    const mask = removePlainBackground(img, 30, 10, 12);
    expect(mask[0]).toBe(0);
    expect(mask[29]).toBe(0);
    expect(mask[5 * 30 + 15]).toBe(255);
  });

  test("treats already transparent edge pixels as background", () => {
    const img = image(10, 10, (x, y) => (x > 2 && x < 7 && y > 2 && y < 7 ? SUBJECT : [0, 0, 0, 0]));
    const mask = removePlainBackground(img, 10, 10);
    expect(mask[0]).toBe(0);
    expect(mask[5 * 10 + 5]).toBe(255);
  });

  test("rejects mismatched buffers instead of reading out of bounds", () => {
    expect(() => removePlainBackground(new Uint8ClampedArray(12), 2, 2)).toThrow(RangeError);
    expect(() => removePlainBackground(new Uint8ClampedArray(0), 0, 0)).toThrow(RangeError);
  });
});

describe("magic wand and brush", () => {
  test("wand removes only the contiguous region it was clicked in", () => {
    // Two separate red squares on white: clicking one must not remove the other.
    const img = image(12, 6, (x, y) => (y >= 1 && y < 5 && ((x >= 1 && x < 5) || (x >= 7 && x < 11)) ? [220, 20, 20] : [255, 255, 255]));
    const mask = wandSelect(img, 12, 6, fullMask(12, 6), 2, 2, 10, "remove");
    expect(mask[2 * 12 + 2]).toBe(0);
    expect(mask[2 * 12 + 8]).toBe(255);
    expect(mask[0]).toBe(255);
  });

  test("wand keep restores a region and ignores clicks outside the image", () => {
    const img = portrait();
    const removed = removePlainBackground(img, 20, 20);
    const restored = wandSelect(img, 20, 20, removed, 0, 0, 10, "keep");
    expect(restored[0]).toBe(255);
    expect(wandSelect(img, 20, 20, removed, -4, 99, 10, "keep")).toEqual(removed);
    expect(removed[0]).toBe(0); // inputs are never mutated
  });

  test("brush strokes paint continuous segments, clipped to the canvas", () => {
    const mask = fullMask(40, 10);
    paintStroke(mask, 40, 10, { x: 2, y: 5 }, { x: 37, y: 5 }, 2, false);
    for (let x = 2; x <= 37; x += 5) expect(mask[5 * 40 + x]).toBe(0);
    expect(mask[0]).toBe(255);
    paintStroke(mask, 40, 10, { x: -10, y: -10 }, { x: -5, y: -5 }, 3, false);
    expect(mask.length).toBe(400);
  });

  test("flood region ignores invalid seeds", () => {
    const region = floodRegion(portrait(), 20, 20, [-1, 400, 1.5], 10);
    expect(region.every(v => v === 0)).toBe(true);
  });
});

describe("edges, compositing and export", () => {
  test("feather softens a hard edge symmetrically and keeps solid areas solid", () => {
    const mask = new Uint8Array(20 * 20);
    for (let y = 0; y < 20; y++) for (let x = 10; x < 20; x++) mask[y * 20 + x] = 255;
    const soft = featherMask(mask, 20, 20, 2);
    expect(soft[10 * 20 + 0]).toBe(0);
    expect(soft[10 * 20 + 19]).toBe(255);
    expect(soft[10 * 20 + 9]).toBeGreaterThan(0);
    expect(soft[10 * 20 + 9]).toBeLessThan(255);
    expect(soft[10 * 20 + 9] + soft[10 * 20 + 10]).toBeCloseTo(255, -1);
    expect(featherMask(mask, 20, 20, 0)).toEqual(mask);
  });

  test("applying a mask only lowers alpha and never revives transparent pixels", () => {
    const img = image(2, 1, (x) => (x ? [9, 9, 9, 0] : [9, 9, 9, 255]));
    const out = applyMask(img, new Uint8Array([128, 255]));
    expect([out[3], out[7]]).toEqual([128, 0]);
    expect(out[0]).toBe(9);
  });

  test("trimmed export crops exactly to the kept subject with padding", () => {
    const img = portrait();
    const cut = applyMask(img, removePlainBackground(img, 20, 20));
    expect(visibleBounds(cut, 20, 20)).toEqual({ x: 6, y: 6, width: 8, height: 8 });
    const padded = visibleBounds(cut, 20, 20, 2)!;
    expect(padded).toEqual({ x: 4, y: 4, width: 12, height: 12 });
    const crop = cropRgba(cut, 20, padded);
    expect(crop.length).toBe(12 * 12 * 4);
    expect(crop[(2 * 12 + 2) * 4 + 3]).toBe(255);
    expect(crop[3]).toBe(0);
    expect(visibleBounds(applyMask(img, new Uint8Array(400)), 20, 20)).toBeNull();
  });

  test("invert and working size", () => {
    expect(Array.from(invertMask(new Uint8Array([0, 255, 100])))).toEqual([255, 0, 155]);
    expect(workingSize(4000, 2000, 1600)).toEqual({ width: 1600, height: 800, scale: 0.4 });
    expect(workingSize(800, 600)).toEqual({ width: 800, height: 600, scale: 1 });
    expect(() => workingSize(0, 10)).toThrow(RangeError);
  });

  test("handles a 1600px working image quickly enough for interactive use", () => {
    const w = 1600, h = 1200;
    const img = image(w, h, (x, y) => ((x - 800) ** 2 + (y - 600) ** 2 < 400 ** 2 ? SUBJECT : PINK));
    const started = performance.now();
    const mask = removePlainBackground(img, w, h);
    featherMask(mask, w, h, 2);
    expect(performance.now() - started).toBeLessThan(4000);
    expect(keptShare(mask)).toBeCloseTo(Math.PI * 400 ** 2 / (w * h), 2);
  });
});

describe("subjects that touch the frame", () => {
  test("a dark top running along the bottom edge is kept, not taken for backdrop", () => {
    // Pink backdrop; dark subject block reaches the bottom edge across most of its width.
    const img = image(40, 40, (x, y) => (y >= 18 && x >= 4 && x < 36 ? [15, 12, 14] : y >= 8 && y < 18 && x >= 14 && x < 26 ? [150, 90, 70] : PINK));
    const mask = removePlainBackground(img, 40, 40, 18);
    expect(mask[0]).toBe(0);                 // backdrop corner removed
    expect(mask[39 * 40 + 20]).toBe(255);    // bottom-edge dark top kept
    expect(mask[12 * 40 + 20]).toBe(255);    // face kept
    expect(mask[39 * 40 + 1]).toBe(0);       // backdrop next to it removed
  });
});
