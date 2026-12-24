/**
 * Real-browser verification of the two new continuous/ambient native motion presets (spin,
 * float — a prerequisite for decomposing `legally-blonde-hero`, whose real default layer
 * motions are exactly spin/float/bob) against the permanent dev-only QA fixture
 * app/qa/builder-appearance/ambient-motion-fixture.tsx. Proves the real WAAPI animation
 * genuinely LOOPS (iterations: Infinity) rather than playing once and freezing like a one-shot
 * entrance preset would. Run via scripts/verify-parallax-local-ui.mjs (which runs every
 * `*-browser.local.spec.ts`).
 */
import { test, expect, type Locator } from "playwright/test";

async function sampleTransform(el: Locator): Promise<string> {
  return el.evaluate((node) => getComputedStyle(node).transform);
}

test("spin and float keep animating well past their own duration — a real infinite loop, not a one-shot that froze", async ({ page }) => {
  await page.goto("/qa/builder-appearance");
  const fixture = page.getByTestId("ambient-motion-fixture");
  await expect(fixture).toBeVisible();
  const hosts = fixture.locator("[data-kcd-motion-for]");
  expect(await hosts.count()).toBe(2);

  for (const host of [hosts.nth(0), hosts.nth(1)]) {
    // Two samples a cycle apart (400ms duration) within the "first play" window — the
    // transform genuinely differs, proving the animation is live at all.
    const early = await sampleTransform(host);
    await page.waitForTimeout(150);
    const mid = await sampleTransform(host);
    expect(mid).not.toBe(early);

    // Now wait well past several full cycles (1200ms = 3x the 400ms duration). A one-shot
    // entrance (fill:"none", iterations:1) would have finished and reverted to no transform
    // by now; the real assertion is that it is STILL changing between two LATE samples —
    // the loop never stopped.
    await page.waitForTimeout(1200);
    const late1 = await sampleTransform(host);
    await page.waitForTimeout(150);
    const late2 = await sampleTransform(host);
    expect(late2).not.toBe(late1);
  }
});
