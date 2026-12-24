/**
 * Real-browser verification of May Lècor's torn-paper biography-wipe scene — the owner's named
 * first acceptance test for native parallax, with May's real "About May Lècor" biography text —
 * against the dev-only QA fixture at `/qa/builder-appearance`
 * (app/qa/builder-appearance/maylecor-biography-fixture.tsx). Exercises the actual rendering
 * engine (KcdPrimitiveSubtree + KcdNativeParallax) and the actual inspector (KcdPrimitivePanel /
 * KcdParallaxControls) — real scroll, real `prefers-reduced-motion` emulation — never a math
 * simulation. Run via scripts/verify-parallax-local-ui.mjs (or an equivalent local dev-server +
 * Playwright run); never discovered by the default playwright.config.ts (same convention as
 * every other .local.spec.ts).
 */
import { test, expect } from "playwright/test";
import { maylecorAboutMayBlocks } from "@/lib/create/maylecor-about-bio";

const REAL_HEADING = maylecorAboutMayBlocks()[0]!.heading;

test.describe("May Lècor — torn-paper biography-wipe scene, real browser", () => {
  test("May's real biography text and the torn-paper panel are both actually on screen", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const scene = page.getByTestId("maylecor-biography-scroll-area");
    await expect(scene.getByText(REAL_HEADING)).toBeVisible();
    const panelImage = scene.locator('img[src*="pink-paper-original.webp"]');
    await expect(panelImage).toBeAttached();
    // The clip-path is applied to the real effects wrapper around the image
    // (`[data-kcd-effects-for]`, from visualEffectStyle()), not the bare <img> tag.
    const effectsWrapper = panelImage.locator("xpath=ancestor::div[@data-kcd-effects-for][1]");
    const clipPath = await effectsWrapper.evaluate((el) => getComputedStyle(el).clipPath);
    expect(clipPath).toContain("polygon(1% 3%"); // the real torn-paper mask, not a plain rectangle
  });

  test("the biography section actually pins (sticky) and holds at the top of the viewport while scrolling", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const scene = page.getByTestId("maylecor-biography-scroll-area");
    const spacer = scene.locator("[data-kcd-pin-spacer-for]").first();
    await expect(spacer).toBeVisible();
    const sticky = spacer.locator("[data-kcd-parallax-for]").first();
    expect(await sticky.evaluate((el) => getComputedStyle(el).position)).toBe("sticky");
    await spacer.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, 300));
    await page.waitForTimeout(150);
    const top = await sticky.evaluate((el) => el.getBoundingClientRect().top);
    expect(Math.abs(top)).toBeLessThan(5); // held at the viewport top, not scrolled away with the hero above it
  });

  test("reduced motion still shows the scene — a real static fallback, not a blank or broken section", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/qa/builder-appearance");
    const scene = page.getByTestId("maylecor-biography-scroll-area");
    await expect(scene.getByText(REAL_HEADING)).toBeVisible();
    const spacer = scene.locator("[data-kcd-pin-spacer-for]").first();
    await spacer.scrollIntoViewIfNeeded();
    await page.waitForTimeout(100);
    await expect(scene.getByText(REAL_HEADING)).toBeVisible(); // still legible, nothing crashed or disappeared
  });

  test("the real inspector (not custom code) edits the scene's own parallax pin duration live", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("maylecor-biography-fixture");
    await fixture.locator("summary", { hasText: "Parallax & scroll choreography" }).first().click();
    await fixture.locator("summary", { hasText: "Pin this element while scrolling" }).first().click();
    const durationInput = fixture.locator("label", { hasText: /Pinned duration/i }).first().locator("input");
    await durationInput.scrollIntoViewIfNeeded();
    await durationInput.fill("500");
    await durationInput.blur();
    await expect(fixture.getByRole("status")).toContainText(/Change parallax/);
    const spacer = page.getByTestId("maylecor-biography-scroll-area").locator("[data-kcd-pin-spacer-for]").first();
    expect(await spacer.evaluate((el) => el.getBoundingClientRect().height)).toBeCloseTo(500, 0);
  });
});
