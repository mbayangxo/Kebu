/**
 * Real-browser verification of the two new continuous/ambient native motion presets (spin,
 * float — a prerequisite for decomposing `legally-blonde-hero`, whose real default layer
 * motions are exactly spin/float/bob) against the permanent dev-only QA fixture
 * app/qa/builder-appearance/ambient-motion-fixture.tsx. Proves the real WAAPI animation
 * genuinely LOOPS (iterations: Infinity) rather than playing once and freezing like a one-shot
 * entrance preset would. Run via scripts/verify-parallax-local-ui.mjs (which runs every
 * `*-browser.local.spec.ts`).
 *
 * Uses condition-based polling rather than fixed sleeps for "has it started moving yet" and
 * "has it moved again" — this shared QA page has grown to carry many real fixtures at once
 * (parallax, presets, kinetic typography, interaction actions, two full K-Direction/May Lècor
 * panes, the KCD<->Canvas translator, …), so how long any one of them takes to actually start
 * its WAAPI animation after mount varies with total page load, not with whether the animation
 * itself is correct. A fixed "wait 150ms then compare" window was a real flake here once the
 * page got heavier — not evidence the animation stopped looping. Polling for the actual
 * condition (not just a longer fixed wait) is the fix that stays correct regardless of how
 * many more fixtures this shared page grows to carry later.
 */
import { test, expect, type Locator } from "playwright/test";

async function sampleTransform(el: Locator): Promise<string> {
  return el.evaluate((node) => getComputedStyle(node).transform);
}

/** Polls until the element's computed transform differs from `baseline`, proving real motion
 * happened — not a guess at how long that should take on a busy shared page. */
async function waitForTransformChange(el: Locator, baseline: string, timeoutMs: number): Promise<string> {
  await expect
    .poll(async () => sampleTransform(el), { timeout: timeoutMs, message: "transform never changed from its baseline" })
    .not.toBe(baseline);
  return sampleTransform(el);
}

test("spin and float keep animating well past their own duration — a real infinite loop, not a one-shot that froze", async ({ page }) => {
  await page.goto("/qa/builder-appearance");
  const fixture = page.getByTestId("ambient-motion-fixture");
  await expect(fixture).toBeVisible();
  const hosts = fixture.locator("[data-kcd-motion-for]");
  expect(await hosts.count()).toBe(2);

  for (const host of [hosts.nth(0), hosts.nth(1)]) {
    // Wait until it has genuinely started moving at all (proves the animation is live), however
    // long this busy page takes to get around to it — then prove it keeps moving well past
    // several full cycles (400ms duration): a one-shot entrance (fill:"none", iterations:1)
    // would have finished and reverted to no further change by then; the real assertion is
    // that two LATE samples still differ — the loop never stopped.
    const early = await sampleTransform(host);
    await waitForTransformChange(host, early, 15_000);
    await page.waitForTimeout(1200);
    const late1 = await sampleTransform(host);
    await waitForTransformChange(host, late1, 15_000);
  }
});
