/**
 * Real-browser verification of the Behance reference's "small floating photo-cutout decoration
 * with handwritten-style caption" technique against the real
 * LegallyBlondeHeroLayout/LegallyBlondeEditCanvas system (docs/KEBU_DEFERRED_ITEMS_LEDGER.md
 * D72/D74/D80/D81) — the QA fixture at
 * app/qa/builder-appearance/maylecor-decorative-cutouts-fixture.tsx. Proves, against the real
 * rendering engine (not a synthetic prop shape):
 *   1. both real May Lècor photo cutouts actually render (not a broken/missing src),
 *   2. each has a real silhouette-outline SVG filter actually applied (the `filter:url(#...)`
 *      on the image resolves to a real <filter> element in the DOM — not a style with nothing
 *      behind it),
 *   3. both captions render with the real "handwriting" font family,
 *   4. this round's own fix — the per-layer motion duration/delay actually reaching the
 *      rendered animation, not just being saved — by reading the live computed
 *      animation-duration/animation-delay off the motion wrapper and confirming each cutout got
 *      its OWN distinct configured value (2600ms/150ms vs 4100ms/400ms), and that the animation
 *      genuinely loops rather than playing once and stopping.
 *
 * Run via scripts/verify-maylecor-decorative-cutouts-local-ui.mjs (same conventions as
 * verify-maylecor-hero-copy-panel-local-ui.mjs/verify-maylecor-biography-local-ui.mjs).
 */
import { test, expect, type Locator } from "playwright/test";

// The "float"/"bob" presets animate the standalone CSS `translate` property (see
// kebu-motion-effects.css's @keyframes kebu-object-float/bob), not the `transform` shorthand —
// getComputedStyle(el).transform stays "none" the whole time since no `transform` declaration is
// ever set; the real, composited motion only shows up on `.translate`. Same convention already
// used by maylecor-hero-copy-panel-browser.local.spec.ts's translateOf() helper.
async function sampleTransform(el: Locator): Promise<string> {
  return el.evaluate((node) => getComputedStyle(node).translate);
}

async function waitForTransformChange(el: Locator, baseline: string, timeoutMs: number): Promise<void> {
  await expect
    .poll(async () => sampleTransform(el), { timeout: timeoutMs, message: "transform never changed from its baseline — motion not actually running" })
    .not.toBe(baseline);
}

test.describe("May Lècor — decorative photo cutouts with captions, real browser", () => {
  test("both real photo cutouts render with their real src, not a placeholder", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("maylecor-decorative-cutouts-fixture");
    await expect(fixture).toBeVisible();
    await expect(fixture.locator('img[src*="decorative-cutout-gold-portrait.png"]:not(.invisible)')).toBeAttached();
    await expect(fixture.locator('img[src*="decorative-cutout-pink-portrait.png"]:not(.invisible)')).toBeAttached();
  });

  test("both captions render with the real text and the handwriting font family", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("maylecor-decorative-cutouts-fixture");
    const gold = fixture.getByText("backstage, golden hour");
    const pink = fixture.getByText("dress rehearsal");
    await expect(gold).toBeVisible();
    await expect(pink).toBeVisible();
    for (const caption of [gold, pink]) {
      const fontFamily = await caption.evaluate((el) => getComputedStyle(el).fontFamily);
      expect(fontFamily.toLowerCase()).toMatch(/cursive|brush script/);
    }
  });

  test("each cutout's real silhouette outline filter is actually applied (not just a style with nothing behind it)", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("maylecor-decorative-cutouts-fixture");
    for (const src of ["decorative-cutout-gold-portrait.png", "decorative-cutout-pink-portrait.png"]) {
      const img = fixture.locator(`img[src*="${src}"]:not(.invisible)`);
      const filterRef = await img.evaluate((el) => getComputedStyle(el).filter);
      const filterId = filterRef.match(/url\("?#([^")]+)"?\)/)?.[1];
      expect(filterId, `expected a real filter:url(#...) on ${src}, got "${filterRef}"`).toBeTruthy();
      await expect(page.locator(`filter#${filterId}`)).toHaveCount(1);
    }
  });

  test("the saved motion duration/delay actually reaches the rendered animation, and each cutout keeps its own distinct value", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("maylecor-decorative-cutouts-fixture");
    const goldMotion = fixture.locator(`img[src*="decorative-cutout-gold-portrait.png"]:not(.invisible)`).locator("xpath=ancestor::div[contains(@class,'kebu-object-motion-')][1]");
    const pinkMotion = fixture.locator(`img[src*="decorative-cutout-pink-portrait.png"]:not(.invisible)`).locator("xpath=ancestor::div[contains(@class,'kebu-object-motion-')][1]");

    const goldDuration = await goldMotion.evaluate((el) => getComputedStyle(el).animationDuration);
    const goldDelay = await goldMotion.evaluate((el) => getComputedStyle(el).animationDelay);
    const pinkDuration = await pinkMotion.evaluate((el) => getComputedStyle(el).animationDuration);
    const pinkDelay = await pinkMotion.evaluate((el) => getComputedStyle(el).animationDelay);

    expect(goldDuration).toBe("2.6s");
    expect(goldDelay).toBe("0.15s");
    expect(pinkDuration).toBe("4.1s");
    expect(pinkDelay).toBe("0.4s");
    // And distinct from each other — this is two independently configured layers, not one
    // shared default leaking across both.
    expect(goldDuration).not.toBe(pinkDuration);
    expect(goldDelay).not.toBe(pinkDelay);

    // Genuinely looping, not a one-shot that plays once and freezes (same technique as
    // tests/creative-core/ambient-motion-browser.local.spec.ts).
    const early = await sampleTransform(goldMotion);
    await waitForTransformChange(goldMotion, early, 15_000);
    await page.waitForTimeout(2800);
    const late1 = await sampleTransform(goldMotion);
    await waitForTransformChange(goldMotion, late1, 15_000);
  });
});
