import { describe, expect, it } from "vitest";
import { residualBorderKeptFraction } from "@/lib/create/segmentation-engine";
import { runSalientSegmentationAsWorkerProcess } from "@/lib/create/segmentation-worker-process";
import { loadRgbaFixture } from "./segmentation-fixtures";

describe.skipIf(process.env.KEBU_RUN_SEGMENTATION_PRODUCTION_TESTS !== "1")("BiRefNet production worker", () => {
  it("extracts the gown at production quality within the real worker deadline", async () => {
    const cacheDir = process.env.KEBU_SEGMENTATION_MODEL_CACHE_DIR;
    if (!cacheDir || process.env.KEBU_SEGMENTATION_OFFLINE !== "1") {
      throw new Error("Use the pinned offline model cache for production-worker acceptance.");
    }
    const { pixels, width, height } = await loadRgbaFixture("gown-complex-backdrop.png");
    const result = await runSalientSegmentationAsWorkerProcess(pixels, width, height, cacheDir);
    expect(result.ok, `Worker outcome: ${result.reason ?? "unknown"}`).toBe(true);
    const mask = result.mask!;
    expect(mask).toHaveLength(width * height);
    expect(residualBorderKeptFraction(mask, width, height, 4)).toBeLessThan(0.25);
    const kept = mask.reduce((total, alpha) => total + Number(alpha > 32), 0) / mask.length;
    expect(kept).toBeGreaterThan(0.15);
    expect(kept).toBeLessThan(0.85);
    console.log(`Production worker rendered the full mask in ${result.elapsedMs} ms.`);
  }, 60_000);
});
