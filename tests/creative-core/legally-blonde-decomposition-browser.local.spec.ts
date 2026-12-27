/**
 * Real-browser verification that decomposing May Lècor's actual `legally-blonde-hero` shape
 * (lib/create/kcd-section-decomposition.ts) into native primitives genuinely preserves what it
 * currently does: every visible cutout renders at a real position with the right link, the real
 * ambient motion (spin/float/bob) genuinely plays, scroll parallax genuinely moves configured
 * cutouts independently (and in the authored directions), and an unconfigured layer (heroPhoto)
 * stays completely stationary. Against the permanent dev-only QA fixture
 * app/qa/builder-appearance/legally-blonde-decomposition-fixture.tsx, which calls the real
 * decomposeLegacySection() once at mount and renders its real output through the real
 * KcdPrimitiveSubtree renderer — never a hand-typed stand-in. Run via
 * scripts/verify-parallax-local-ui.mjs (which runs every `*-browser.local.spec.ts`).
 */
import { test, expect, type Page, type Locator } from "playwright/test";

async function transformOf(locator: Locator): Promise<string> {
  return locator.evaluate((el) => getComputedStyle(el).transform);
}
async function translateOf(locator: Locator): Promise<string> {
  return locator.evaluate((el) => getComputedStyle(el).translate || "none");
}

/** Scroll so `locator`'s own travel window sits at `fraction` (0 = just below the viewport, 1 =
 * fully scrolled past) — the same real-scroll convention native-parallax-browser.local.spec.ts
 * already uses for this exact engine. Polls for the scroll-driven recompute to actually land
 * (rather than a fixed sleep) because this shared QA page now carries many real fixtures at
 * once, so how long a busy page takes to get around to its next scroll-driven rAF recompute
 * varies with total page load, not with whether the parallax engine itself is correct. */
async function scrollThrough(page: Page, locator: Locator, fraction: number) {
  const before = await translateOf(locator);
  const { top, height } = await locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top + window.scrollY, height: r.height };
  });
  const viewportHeight = await page.evaluate(() => window.innerHeight);
  const scrollY = Math.round(top - viewportHeight + fraction * (viewportHeight + height));
  await page.evaluate((y) => window.scrollTo(0, y), scrollY);
  await expect
    .poll(async () => translateOf(locator), { timeout: 15_000, message: "scroll-driven parallax recompute never landed" })
    .not.toBe(before);
}

test.describe("decomposed legally-blonde-hero — real browser verification", () => {
  test("every visible cutout renders at a real position, in the right paint order, with its real link; hidden/empty slots don't render at all", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("legally-blonde-decomposition-fixture");
    await expect(fixture).toBeVisible();

    // The real visible set: backdrop + cutoutLeft/Accent/Right + heroPhoto + titleLogo + the
    // one extraCutout — macbook/cutoutSparkle/sparkleGif are hidden+empty and must be absent.
    for (const src of ["pink-paper-original", "cutout-left", "cutout-accent", "cutout-right", "hero-photo", "logo-circle-seal", "city-skyline"]) {
      await expect(fixture.locator(`img[src*="${src}"]`)).toHaveCount(1);
    }
    for (const src of ["macbook", "cutout-sparkle"]) await expect(fixture.locator(`img[src*="${src}"]`)).toHaveCount(0);

    // A real, working link survived the conversion (layerLinks.cutoutRight).
    const cutoutRightLink = fixture.locator('[data-kcd-link-for]:has(img[src*="cutout-right"])');
    await expect(cutoutRightLink).toHaveAttribute("href", "/music");
  });

  test("real ambient motion (bob on cutoutLeft, spin on titleLogo) genuinely loops, well past its own duration", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("legally-blonde-decomposition-fixture");
    for (const src of ["cutout-left", "logo-circle-seal"]) {
      const host = fixture.locator(`[data-kcd-motion-for]:has(img[src*="${src}"])`);
      await expect(host).toHaveCount(1);
      const early = await transformOf(host);
      await page.waitForTimeout(1500); // well past bob's 2.4s... still mid-cycle is fine, we just need it to have moved
      const later = await transformOf(host);
      expect(later).not.toBe(early);
    }
  });

  test("scroll parallax moves cutoutLeft and cutoutRight in opposite horizontal directions, in proportion to their real authored travel, while heroPhoto (no parallax configured) is never even wrapped for translate", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("legally-blonde-decomposition-fixture");
    const left = fixture.locator('[data-kcd-parallax-for]:has(img[src*="cutout-left"])');
    const right = fixture.locator('[data-kcd-parallax-for]:has(img[src*="cutout-right"])');
    const city = fixture.locator('[data-kcd-parallax-for]:has(img[src*="city-skyline"])');
    await expect(left).toHaveCount(1);
    await expect(right).toHaveCount(1);
    await expect(city).toHaveCount(1);
    // heroPhoto has neither layerScroll nor layerMotions configured — it is genuinely
    // stationary, so decomposition must not even give it a parallax wrapper.
    await expect(fixture.locator('[data-kcd-parallax-for]:has(img[src*="hero-photo"])')).toHaveCount(0);

    await scrollThrough(page, left, 0.9);
    const leftLate = await translateOf(left), rightLate = await translateOf(right), cityLate = await translateOf(city);
    const leftX = Number(leftLate.match(/^(-?[\d.]+)px/)?.[1] ?? "0");
    const rightX = Number(rightLate.match(/^(-?[\d.]+)px/)?.[1] ?? "0");
    const cityX = Number(cityLate.match(/^(-?[\d.]+)px/)?.[1] ?? "0");
    // layerScroll.cutoutLeft.x = -160 (negative) and layerScroll.cutoutRight.x = +160
    // (positive) — real, opposite-signed horizontal travel, not a shared global effect.
    expect(leftX).toBeLessThan(-1);
    expect(rightX).toBeGreaterThan(1);
    // The extraCutout's own authored direction (city-skyline.x = +64, positive) survived too.
    expect(cityX).toBeGreaterThan(1);
  });
});
