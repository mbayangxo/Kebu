import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { defaultUpscaleFallbackAdvice, runImageUpscaleAsWorkerProcess } from "../../lib/create/image-upscale-worker-process";

// Deterministic coverage of the worker-process wrapper's failure classification, using small fake
// scripts instead of the real, slow (~70s), memory-heavy Swin2SR model — mirrors
// tests/create/segmentation-worker-process.test.ts's own approach for BiRefNet. The real success
// path (genuine 2x upscale with visibly sharper output) was verified separately against the
// actual model on a real low-resolution test photo — see the ledger entry for this directive.

const FIXTURES_DIR = path.resolve(__dirname, "../fixtures/image-upscale-workers");
const scriptPath = (name: string) => path.join(FIXTURES_DIR, name);

const WIDTH = 4;
const HEIGHT = 4;
const pixels = new Uint8ClampedArray(WIDTH * HEIGHT * 4).fill(128);

describe("runImageUpscaleAsWorkerProcess", () => {
  it("refuses to launch the full model when the host lacks its memory budget", async () => {
    const available = vi.spyOn(process, "availableMemory").mockReturnValue(1 * 1024 ** 3);
    try {
      const outcome = await runImageUpscaleAsWorkerProcess(pixels, WIDTH, HEIGHT, "/tmp/does-not-matter");
      expect(outcome).toMatchObject({ ok: false, reason: "capacity" });
      expect(defaultUpscaleFallbackAdvice(outcome)).toContain("Try again");
    } finally {
      available.mockRestore();
    }
  });

  it("reports ok:true with a real 2x-sized image and elapsed time on success", async () => {
    const result = await runImageUpscaleAsWorkerProcess(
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
    expect(result.width).toBe(WIDTH * 2);
    expect(result.height).toBe(HEIGHT * 2);
    expect(result.pixels).toBeDefined();
    expect(result.pixels?.length).toBe(WIDTH * 2 * HEIGHT * 2 * 4);
    expect(defaultUpscaleFallbackAdvice(result)).toBeNull();
  });

  it("reports a distinct, named error when the worker runs but fails cleanly", async () => {
    const result = await runImageUpscaleAsWorkerProcess(
      pixels,
      WIDTH,
      HEIGHT,
      "/tmp/does-not-matter",
      5000,
      scriptPath("fake-error.mjs"),
    );
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("error");
    expect(result.error).toContain("simulated restore failure");
    expect(result.pixels).toBeUndefined();
    expect(defaultUpscaleFallbackAdvice(result)).toMatch(/went wrong restoring/i);
  });

  it("reports reason:\"killed\" when the process exits with no JSON output at all", async () => {
    const result = await runImageUpscaleAsWorkerProcess(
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
    expect(defaultUpscaleFallbackAdvice(result)).toMatch(/ran out of resources/i);
  });

  it("reports reason:\"timeout\" and kills the child when it exceeds timeoutMs", async () => {
    const start = Date.now();
    const result = await runImageUpscaleAsWorkerProcess(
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
    expect(elapsed).toBeLessThan(5000);
    expect(defaultUpscaleFallbackAdvice(result)).toMatch(/took too long/i);
  });
});
