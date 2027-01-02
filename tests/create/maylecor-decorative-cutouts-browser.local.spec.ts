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

  test("the three newer real photo cutouts (from previously-unused panels of the same two contact sheets) also render with their real src", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("maylecor-decorative-cutouts-fixture");
    for (const filename of ["decorative-cutout-gold-full.png", "decorative-cutout-gold-profile.png", "decorative-cutout-pink-tulle.png"]) {
      await expect(fixture.locator(`img[src*="${filename}"]:not(.invisible)`)).toBeAttached();
    }
  });

  test("both captions render with the real text and the handwriting font family", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("maylecor-decorative-cutouts-fixture");
    const gold = fixture.getByText("backstage, golden hour");
    const pink = fixture.getByText("today's shade of pink");
    await expect(gold).toBeVisible();
    await expect(pink).toBeVisible();
    for (const caption of [gold, pink]) {
      const fontFamily = await caption.evaluate((el) => getComputedStyle(el).fontFamily);
      expect(fontFamily.toLowerCase()).toMatch(/cursive|brush script/);
    }
  });

  test("each cutout's real silhouette outline (and duotone) filter is actually applied (not just a style with nothing behind it)", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("maylecor-decorative-cutouts-fixture");
    for (const src of ["decorative-cutout-gold-portrait.png", "decorative-cutout-pink-portrait.png"]) {
      const img = fixture.locator(`img[src*="${src}"]:not(.invisible)`);
      // Since D82's fix, the combined duotone+outline filter lives on the non-clipping outer
      // wrapper two levels up (not the <img> itself — see legally-blonde-edit-canvas.tsx's own
      // comment on why), so a decorative outline can bleed past a tightly-cropped subject.
      const filterHost = img.locator("xpath=ancestor::div[2]");
      const filterRef = await filterHost.evaluate((el) => getComputedStyle(el).filter);
      const filterIds = [...filterRef.matchAll(/url\("?#([^")]+)"?\)/g)].map((m) => m[1]);
      const outlineId = filterIds.find((id) => id?.startsWith("kebu-outline-"));
      expect(outlineId, `expected a real outline filter:url(#kebu-outline-...) on ${src}, got "${filterRef}"`).toBeTruthy();
      await expect(page.locator(`filter#${outlineId}`)).toHaveCount(1);
      const duotoneId = filterIds.find((id) => id?.startsWith("kebu-duotone-"));
      expect(duotoneId, `expected a real duotone filter:url(#kebu-duotone-...) on ${src}, got "${filterRef}"`).toBeTruthy();
      await expect(page.locator(`filter#${duotoneId}`)).toHaveCount(1);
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

    expect(goldDuration).toBe("3.2s");
    expect(goldDelay).toBe("0.15s");
    expect(pinkDuration).toBe("3.8s");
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

    // Real one-directional "lift" (owner, 2026-12-31: "movement is not up and down, just lifting
    // upward"), not the old oscillating float/bob — the ambient wrapper closest to each image now
    // carries the "lift" class specifically.
    const goldClass = await goldMotion.getAttribute("class");
    const pinkClass = await pinkMotion.getAttribute("class");
    expect(goldClass).toContain("kebu-object-motion-lift");
    expect(pinkClass).toContain("kebu-object-motion-lift");
  });

  test("each cutout has a real non-rectangular artistic frame shape (clip-path), not a flat rectangle", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("maylecor-decorative-cutouts-fixture");
    for (const src of ["decorative-cutout-gold-portrait.png", "decorative-cutout-pink-portrait.png"]) {
      const img = fixture.locator(`img[src*="${src}"]:not(.invisible)`);
      const clipBox = img.locator("xpath=ancestor::div[contains(@class,'overflow-hidden')][1]");
      const clipPath = await clipBox.evaluate((el) => getComputedStyle(el).clipPath);
      expect(clipPath, `expected a real clip-path shape on ${src}, got "${clipPath}"`).not.toBe("none");
      expect(clipPath).toContain("polygon(");
    }
  });

  test("the three newer cutouts also each have a real outline filter, duotone filter, and non-rectangular frame shape", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("maylecor-decorative-cutouts-fixture");
    for (const src of ["decorative-cutout-gold-full.png", "decorative-cutout-gold-profile.png", "decorative-cutout-pink-tulle.png"]) {
      const img = fixture.locator(`img[src*="${src}"]:not(.invisible)`);
      const filterHost = img.locator("xpath=ancestor::div[2]");
      const filterRef = await filterHost.evaluate((el) => getComputedStyle(el).filter);
      const filterIds = [...filterRef.matchAll(/url\("?#([^")]+)"?\)/g)].map((m) => m[1]);
      expect(filterIds.some((id) => id?.startsWith("kebu-outline-")), `expected an outline filter on ${src}, got "${filterRef}"`).toBe(true);
      expect(filterIds.some((id) => id?.startsWith("kebu-duotone-")), `expected a duotone filter on ${src}, got "${filterRef}"`).toBe(true);
      const clipBox = img.locator("xpath=ancestor::div[contains(@class,'overflow-hidden')][1]");
      const clipPath = await clipBox.evaluate((el) => getComputedStyle(el).clipPath);
      expect(clipPath, `expected a real clip-path shape on ${src}, got "${clipPath}"`).not.toBe("none");
      expect(clipPath).toContain("polygon(");
    }
  });

  test("the real scroll-triggered entrance stays hidden off-screen, then fades/flies in once actually scrolled into view", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("maylecor-decorative-cutouts-fixture");
    // This QA page stacks many fixtures vertically; this one starts far below the initial
    // viewport (confirmed directly: ~19000px from the top on this page) — a real opportunity to
    // prove the entrance is genuinely scroll-gated, not just "always on" once mounted.
    const entrance = fixture.locator('[data-kebu-source="decorative-gold-portrait"] > div').first();
    // Read after hydration and the entrance delay, not on the first paint. A rise
    // animation that incorrectly starts at load also begins at opacity 0, so an
    // immediate read can pass even when the entrance is not actually scroll-gated.
    await expect
      .poll(async () => entrance.evaluate((el) => getComputedStyle(el).opacity), { timeout: 5_000 })
      .toBe("0");
    await page.waitForTimeout(800);
    const beforeScroll = await entrance.evaluate((el) => getComputedStyle(el).opacity);
    expect(beforeScroll, "expected the entrance to stay hidden before the fixture is ever scrolled into view").toBe("0");

    // The fixture is taller than the viewport. Scrolling the section itself only
    // brings its nearest edge into view, which can leave the cutouts off-screen.
    // Scroll each cutout so the entrance observer actually sees it.
    for (const id of ["decorative-gold-portrait", "decorative-pink-portrait"]) {
      // The entrance wrapper is the direct-child <div> of the per-cutout source element
      // (data-kebu-source), itself the direct parent of the inner ambient-motion <div> —
      // a stable structural selector, not a fragile class/style string match.
      const source = fixture.locator(`[data-kebu-source="${id}"]`);
      await source.evaluate((el) => el.scrollIntoView({ block: "center", inline: "nearest" }));
      // Yield two frames so the entrance observer can start and see the cutout.
      // Polling immediately can race the observer's own double-rAF delay.
      await page.evaluate(() => new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      }));
      const entranceWrapper = source.locator(":scope > div").first();
      await expect
        .poll(async () => entranceWrapper.evaluate((el) => getComputedStyle(el).opacity), { timeout: 10_000 })
        .toBe("1");
    }
  });
});
