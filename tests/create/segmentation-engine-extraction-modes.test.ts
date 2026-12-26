import { describe, expect, it } from "vitest";
import {
  BIREFNET_BATCH_CONCURRENCY,
  batchSegment,
  extractSubject,
  type SegmentationResult,
} from "../../lib/create/segmentation-engine";

// Real, deterministic coverage for the two D36 gaps that don't need a real model to verify:
// (1) the quick/professional extraction-mode distinction actually runs decontamination only for
//     "professional", and leaves "quick" pixel-for-pixel untouched; (2) batch processing honours
//     a bounded concurrency cap and reports each item's own outcome independently.

function fakeResult(mask: Uint8Array): SegmentationResult {
  return { mask, model: "modnet-portrait", elapsedMs: 1 };
}

describe("extractSubject", () => {
  const width = 3;
  const height = 1;
  // Pixel 0: fully-kept blue foreground. Pixel 1: a genuine semi-transparent edge pixel, the
  // real ~50/50 linear blend of that same blue foreground with the red background. Pixel 2: a
  // fully-removed pixel showing the real red background, which is what lets
  // `estimateRemovedBackgroundColor` find a real background colour to unmix pixel 1 against
  // (with no fully-removed pixel at all, there is nothing to estimate from and decontamination
  // is correctly a no-op — covered by cutout-mask-decontamination.test.ts).
  const pixels = new Uint8ClampedArray([
    0, 0, 255, 255, // pixel 0: kept, blue
    128, 0, 128, 255, // pixel 1: edge, 50/50 red/blue blend
    255, 0, 0, 255, // pixel 2: removed, red background
  ]);
  const mask = new Uint8Array([255, 128, 0]);

  it("quick mode returns the raw mask and no decontaminated pixels", async () => {
    const result = await extractSubject(pixels, width, height, async () => fakeResult(mask), "quick");
    expect(result.mode).toBe("quick");
    expect(result.decontaminatedPixels).toBeUndefined();
    expect(result.mask).toBe(mask);
  });

  it("professional mode decontaminates the real semi-transparent edge band", async () => {
    const result = await extractSubject(pixels, width, height, async () => fakeResult(mask), "professional");
    expect(result.mode).toBe("professional");
    expect(result.decontaminatedPixels).toBeDefined();
    const out = result.decontaminatedPixels!;
    // Fully-kept pixel (index 0) must be unchanged.
    expect(out[0]).toBe(0);
    expect(out[1]).toBe(0);
    expect(out[2]).toBe(255);
    // The edge pixel (index 1, offset 4) should move back toward the true blue foreground, away
    // from the raw 50/50 blend: red (index 4) should drop well below 128, blue (index 6) should
    // rise toward 255.
    expect(out[4]).toBeLessThan(128);
    expect(out[6]).toBeGreaterThan(128);
  });
});

describe("batchSegment", () => {
  it("runs every item and reports success independently", async () => {
    const items = [1, 2, 3].map((n) => ({ id: `item-${n}`, input: n }));
    const outcomes = await batchSegment(
      items,
      async (n: number) => fakeResult(new Uint8Array([n])),
      2,
    );
    expect(outcomes).toHaveLength(3);
    expect(outcomes.every((o) => o.ok)).toBe(true);
    expect(outcomes.map((o) => o.result?.mask[0])).toEqual([1, 2, 3]);
  });

  it("isolates one item's failure from the rest of the batch", async () => {
    const items = [1, 2, 3].map((n) => ({ id: `item-${n}`, input: n }));
    const outcomes = await batchSegment(
      items,
      async (n: number) => {
        if (n === 2) throw new Error("simulated failure on item 2");
        return fakeResult(new Uint8Array([n]));
      },
      3,
    );
    expect(outcomes[0].ok).toBe(true);
    expect(outcomes[1].ok).toBe(false);
    expect(outcomes[1].error).toContain("simulated failure on item 2");
    expect(outcomes[2].ok).toBe(true);
  });

  it("never runs more than `concurrency` items at once", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const items = Array.from({ length: 6 }, (_, i) => ({ id: `item-${i}`, input: i }));
    await batchSegment(
      items,
      async (n: number) => {
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 10));
        inFlight--;
        return fakeResult(new Uint8Array([n]));
      },
      2,
    );
    expect(maxInFlight).toBeLessThanOrEqual(2);
  });

  it("rejects a non-positive-integer concurrency", async () => {
    await expect(batchSegment([], async () => fakeResult(new Uint8Array()), 0)).rejects.toThrow(RangeError);
  });

  it("exposes a stricter BiRefNet-specific default reflecting its real OOM risk", () => {
    expect(BIREFNET_BATCH_CONCURRENCY).toBe(1);
  });
});
