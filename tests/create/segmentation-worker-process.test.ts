import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { defaultFallbackAdvice, runSalientSegmentationAsWorkerProcess } from "../../lib/create/segmentation-worker-process";

// Deterministic coverage of the three-way failure classification in
// segmentation-worker-process.ts, using small fake worker scripts instead of the real, slow,
// memory-heavy BiRefNet worker. The real "killed" and "timeout" paths were each confirmed by hand
// against the genuine worker script during development (a real OOM kill reproduced twice against
// the actual gown fixture: exit 137, no stdout). These tests exist so that classification logic
// itself — not the real model — has fast, reliable, repeatable coverage that doesn't depend on
// reproducing an actual out-of-memory condition on every run.

const FIXTURES_DIR = path.resolve(__dirname, "../fixtures/segmentation-workers");
const scriptPath = (name: string) => path.join(FIXTURES_DIR, name);

const WIDTH = 4;
const HEIGHT = 4;
const pixels = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(128);

describe("runSalientSegmentationAsWorkerProcess", () => {
  it("refuses to launch the full model when the host lacks its memory budget", async () => {
    const available = vi.spyOn(process, "availableMemory").mockReturnValue(4 * 1024 ** 3);
    try {
      const outcome = await runSalientSegmentationAsWorkerProcess(pixels, WIDTH, HEIGHT, "/tmp/does-not-matter");
      expect(outcome).toMatchObject({ ok: false, reason: "capacity" });
      expect(defaultFallbackAdvice(outcome)).toContain("Try again");
    } finally {
      available.mockRestore();
    }
  });

  it("reports ok:true with a real mask and elapsed time on success", async () => {
    const result = await runSalientSegmentationAsWorkerProcess(
      pixels,
      WIDTH,
      HEIGHT,
      "/tmp/does-not-matter",
      5000,
      scriptPath("fake-success.mjs"),
    );
    expect(result.ok).toBe(true);
    expect(result.reason).toBeUndefined();
    expect(result.elapsedMs).toBe(12);
    expect(result.mask).toBeDefined();
    expect(result.mask?.length).toBe(WIDTH * HEIGHT);
    expect(Array.from(result.mask ?? [])).toEqual(new Array(WIDTH * HEIGHT).fill(255));
    expect(defaultFallbackAdvice(result)).toBeNull();
  });

  it("reports a distinct, named error when the worker runs but fails cleanly", async () => {
    const result = await runSalientSegmentationAsWorkerProcess(
      pixels,
      WIDTH,
      HEIGHT,
      "/tmp/does-not-matter",
      5000,
      scriptPath("fake-error.mjs"),
    );
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("error");
    expect(result.error).toContain("simulated decode failure");
    expect(result.mask).toBeUndefined();
    expect(defaultFallbackAdvice(result)).toBe("Something went wrong preparing this cutout. You can try again.");
  });

  it("reports reason:\"killed\" when the process exits with no JSON output at all", async () => {
    const result = await runSalientSegmentationAsWorkerProcess(
      pixels,
      WIDTH,
      HEIGHT,
      "/tmp/does-not-matter",
      5000,
      scriptPath("fake-killed.mjs"),
    );
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("killed");
    expect(result.error).toMatch(/no result/i);
    expect(defaultFallbackAdvice(result)).toMatch(/ran out of resources/i);
  });

  it("reports reason:\"timeout\" and kills the child when it exceeds timeoutMs", async () => {
    const start = Date.now();
    const result = await runSalientSegmentationAsWorkerProcess(
      pixels,
      WIDTH,
      HEIGHT,
      "/tmp/does-not-matter",
      300,
      scriptPath("fake-timeout.mjs"),
    );
    const elapsed = Date.now() - start;
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("timeout");
    // Confirms the timeout actually fired near its bound rather than the promise hanging forever
    // until some unrelated outer test timeout killed it.
    expect(elapsed).toBeLessThan(5000);
    expect(defaultFallbackAdvice(result)).toMatch(/took too long/i);
  });
});
