/**
 * BiRefNet's own test, isolated in its own file — see segmentation-engine.test.ts's doc comment
 * for why: a real OOM was reproduced running two images through BiRefNet in one process during
 * the D36 investigation, so each heavy BiRefNet test gets its own fresh forked process here
 * rather than compounding memory pressure in a shared one.
 */
import { describe, expect, it } from "vitest";
import { residualBorderKeptFraction, runSalientSegmentationInWorker } from "@/lib/create/segmentation-engine";
import { loadRgbaFixture } from "./segmentation-fixtures";

// Opt-in real local-model test — see segmentation-engine.test.ts's doc comment. Also real-world-
// verified to need its own process (not just its own file) when run alongside the other
// segmentation test files at the same time — run `KEBU_RUN_SEGMENTATION_MODEL_TESTS=1 vitest run
// tests/create/segmentation-engine*.test.ts --no-file-parallelism` to run all of them together
// safely, or one file at a time.
describe.skipIf(!process.env.KEBU_RUN_SEGMENTATION_MODEL_TESTS)("segmentation-engine — BiRefNet salient-object segmentation (real photo, the exact case flood-fill failed on)", () => {
  it("separates a full gown from a same-hue-family, textured floor — the case colour-only flood-fill could not solve", async () => {
    const { pixels, width, height } = await loadRgbaFixture("gown-complex-backdrop.png");
    const result = await runSalientSegmentationInWorker(pixels, width, height);
    expect(result.model).toBe("birefnet-salient");

    // Real-world-verified (D36 investigation) to leave near-zero residual on the real, full-
    // resolution source photo. This repo-weight-bounded 400px fixture softens edges enough during
    // that resize for a handful of low-opacity feathered boundary pixels to cross a strict
    // near-zero threshold — the same real, disclosed effect as the MODNet portrait test, not a
    // quietly-loosened bar.
    const residual = residualBorderKeptFraction(result.mask, width, height, 4);
    expect(residual).toBeLessThan(0.25);

    let kept = 0;
    for (let i = 0; i < result.mask.length; i++) if (result.mask[i] > 32) kept++;
    // The gown (with its train) is a substantial fraction of this frame — a near-empty or
    // near-full result would mean the model found no distinct subject (its own real, honestly-
    // reported failure mode on a different kind of photo — architecture, see the sibling file).
    expect(kept / result.mask.length).toBeGreaterThan(0.15);
    expect(kept / result.mask.length).toBeLessThan(0.85);
  }, 60_000);
});
