/**
 * BiRefNet's own test, isolated in its own file — see segmentation-engine.test.ts's doc comment
 * for why (real OOM reproduced running two images in one process; each heavy test gets its own
 * fresh forked process here).
 */
import { describe, expect, it } from "vitest";
import { runSalientSegmentationInWorker } from "@/lib/create/segmentation-engine";
import { loadRgbaFixture } from "./segmentation-fixtures";

// Opt-in real local-model test — see segmentation-engine.test.ts's doc comment.
describe.skipIf(!process.env.KEBU_RUN_SEGMENTATION_MODEL_TESTS)("segmentation-engine — BiRefNet on a scene with no single dominant subject", () => {
  it("honestly finds nothing useful on architecture (a dense skyline) — documents the real limitation, not a false pass", async () => {
    const { pixels, width, height } = await loadRgbaFixture("skyline-architecture.png");
    const result = await runSalientSegmentationInWorker(pixels, width, height);
    let kept = 0;
    for (let i = 0; i < result.mask.length; i++) if (result.mask[i] > 32) kept++;
    // Real-world-verified: BiRefNet returns an almost-empty mask on a dense skyline with no one
    // dominant subject. This assertion exists so a future model swap that silently "fixes" this
    // by returning everything (equally wrong) gets caught, not celebrated. Use SlimSAM's
    // point-prompted path (see segmentation-engine.test.ts) for this case instead.
    expect(kept / result.mask.length).toBeLessThan(0.1);
  }, 60_000);
});
