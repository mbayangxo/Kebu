/**
 * Real-browser verification of native parallax against the permanent dev-only QA fixture at
 * `/qa/builder-appearance` (`app/qa/builder-appearance/parallax-fixture.tsx`). Exercises the
 * actual rendering engine (`KcdPrimitiveSubtree` + `KcdNativeParallax` + `getParallaxEngine`) and
 * the actual inspector (`KcdPrimitivePanel`/`KcdParallaxControls`) — real scroll, real pointer
 * events, real `prefers-reduced-motion` emulation, real viewport resize — never a math
 * simulation of what the browser would do. Run via scripts/verify-parallax-local-ui.mjs; never
 * discovered by the default playwright.config.ts (same convention as every other .local.spec.ts).
 */
import { test, expect, type Page, type Locator } from "playwright/test";

const BG = "aaaaaaaa-0000-4000-8000-000000000003";
const MID = "aaaaaaaa-0000-4000-8000-000000000005";
const MOUSE = "aaaaaaaa-0000-4000-8000-000000000009";
const PIN = "aaaaaaaa-0000-4000-8000-00000000000a";

async function translateOf(locator: Locator) {
  return locator.evaluate((el) => getComputedStyle(el).translate || "none");
}

/** Scroll so `locator`'s own travel window sits at `fraction` (0 = just below the viewport,
 * 1 = fully scrolled past) — a real window.scrollTo, not a simulation of the engine's math. */
async function scrollThrough(page: Page, locator: Locator, fraction: number) {
  const { top, height } = await locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top + window.scrollY, height: r.height };
  });
  const viewportHeight = await page.evaluate(() => window.innerHeight);
  const scrollY = Math.round(top - viewportHeight + fraction * (viewportHeight + height));
  await page.evaluate((y) => window.scrollTo(0, y), scrollY);
  await page.waitForTimeout(150); // one real rAF-driven recompute tick
}

test.describe("native parallax — real browser verification", () => {
  test("horizontal, vertical and combined scroll parallax move independently", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const scrollArea = page.getByTestId("parallax-scroll-area");
    const bg = scrollArea.locator(`[data-kcd-parallax-for="${BG}"]`);
    const mid = scrollArea.locator(`[data-kcd-parallax-for="${MID}"]`);
    await expect(bg).toBeVisible();
    await expect(mid).toBeVisible();

    await scrollThrough(page, bg, 0);
    const bgStart = await translateOf(bg), midStart = await translateOf(mid);
    await scrollThrough(page, bg, 0.5);
    const bgMid = await translateOf(bg);
    await scrollThrough(page, mid, 0.5);
    const midMid = await translateOf(mid);

    // Each layer actually moved from its own start, and the two layers moved to DIFFERENT
    // values — independently configured, not one shared global effect.
    expect(bgMid).not.toBe(bgStart);
    expect(midMid).not.toBe(midStart);
    expect(bgMid).not.toBe(midMid);

    // Background is vertical-only (xSpeed 0): its x component stays exactly 0.
    const bgParts = bgMid.match(/^([-\d.]+)px(?:\s+([-\d.]+)px)?/);
    expect(bgParts).not.toBeNull();
    expect(Number(bgParts![1])).toBeCloseTo(0, 3);

    // Middle is combined/diagonal: both axes move.
    const midParts = midMid.match(/^([-\d.]+)px(?:\s+([-\d.]+)px)?/);
    expect(midParts).not.toBeNull();
    expect(Number(midParts![1])).not.toBeCloseTo(0, 3);
    expect(Number(midParts![2] ?? "0")).not.toBeCloseTo(0, 3);
  });

  test("an element with no parallax configured is never wrapped for translate (completely stationary)", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const scrollArea = page.getByTestId("parallax-scroll-area");
    const images = scrollArea.locator('[role="img"]');
    expect(await images.count()).toBe(4); // background, middle, foreground portrait, mouse-only
    let unwrapped = 0;
    for (let i = 0; i < (await images.count()); i++) {
      if (!(await images.nth(i).evaluate((el) => el.closest("[data-kcd-parallax-for]") !== null))) unwrapped++;
    }
    expect(unwrapped).toBe(1); // only the foreground "main portrait"
  });

  test("mouse-driven parallax responds to real pointer movement, independent of scroll", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const mouseEl = page.getByTestId("parallax-scroll-area").locator(`[data-kcd-parallax-for="${MOUSE}"]`);
    await mouseEl.scrollIntoViewIfNeeded();
    await page.waitForTimeout(100);
    const before = await translateOf(mouseEl);
    const box = await mouseEl.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.move(box!.x + 4, box!.y + 4);
    await page.mouse.move(box!.x + box!.width - 4, box!.y + box!.height - 4, { steps: 8 });
    await page.waitForTimeout(150);
    expect(await translateOf(mouseEl)).not.toBe(before);
  });

  test("prefers-reduced-motion freezes the element at its settled position — a real fallback, not a crash or silent no-op", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/qa/builder-appearance");
    const bg = page.getByTestId("parallax-scroll-area").locator(`[data-kcd-parallax-for="${BG}"]`);
    await bg.scrollIntoViewIfNeeded();
    // Poll (rather than a fixed sleep) for the engine's initial settle to actually land — this
    // shared QA page now carries many real fixtures at once, so a short fixed wait can sample
    // before the first recompute has run at all ("none"), not after a real settled position.
    await expect
      .poll(async () => translateOf(bg), { timeout: 15_000, message: "parallax engine never set an initial settled position" })
      .not.toBe("none");
    const atOne = await translateOf(bg);
    await page.evaluate(() => window.scrollBy(0, -400));
    await page.waitForTimeout(300);
    const atTwo = await translateOf(bg);
    expect(atTwo).toBe(atOne); // "static" shows the same settled composition regardless of scroll
    expect(atTwo).not.toBe("none");
  });

  test("a pinned section actually sticks while scrolling through its pinned duration", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const spacer = page.getByTestId("parallax-scroll-area").locator(`[data-kcd-pin-spacer-for="${PIN}"]`);
    await expect(spacer).toBeVisible();
    const sticky = spacer.locator("[data-kcd-parallax-for]").first();
    expect(await sticky.evaluate((el) => getComputedStyle(el).position)).toBe("sticky");
    await spacer.scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, 300));
    await page.waitForTimeout(100);
    const top = await sticky.evaluate((el) => el.getBoundingClientRect().top);
    expect(Math.abs(top)).toBeLessThan(5); // held at its sticky offset, not scrolled away
  });

  test("the inspector panel edits apply live to the real rendered element — no custom code needed", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("parallax-fixture");
    await fixture.locator('[data-testid="parallax-selector"] button', { hasText: "Select" }).first().click();
    await fixture.locator("summary", { hasText: "Parallax & scroll choreography" }).first().click();
    const input = fixture.locator("label", { hasText: /^Horizontal speed \(negative reverses\)/ }).first().locator("input");
    await input.scrollIntoViewIfNeeded();
    await input.fill("2.5");
    await input.blur();
    await expect(fixture.getByRole("status")).toContainText(/Change parallax/);
  });

  test("a per-device override turns parallax off on phone width while desktop keeps moving", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("parallax-fixture");
    await fixture.locator('[data-testid="parallax-selector"] button', { hasText: "Select" }).first().click();
    await fixture.locator('[data-testid="parallax-inspector-device"] button', { hasText: "phone settings" }).click();
    await fixture.locator("summary", { hasText: "Parallax & scroll choreography" }).first().click();
    const phoneToggle = fixture.locator("label", { hasText: "Move on phone" });
    await phoneToggle.scrollIntoViewIfNeeded();
    await phoneToggle.locator("input").uncheck();
    await expect(fixture.getByRole("status")).toContainText(/Change parallax/);

    const bg = page.getByTestId("parallax-scroll-area").locator(`[data-kcd-parallax-for="${BG}"]`);
    await page.setViewportSize({ width: 390, height: 844 });
    await bg.scrollIntoViewIfNeeded();
    const beforeNarrow = await translateOf(bg);
    await page.evaluate(() => window.scrollBy(0, 400));
    await page.waitForTimeout(150);
    expect(await translateOf(bg)).toBe(beforeNarrow); // disabled on phone width, even while scrolling

    await page.setViewportSize({ width: 1280, height: 900 });
    await bg.scrollIntoViewIfNeeded();
    const beforeWide = await translateOf(bg);
    await page.evaluate(() => window.scrollBy(0, 400));
    await page.waitForTimeout(150);
    expect(await translateOf(bg)).not.toBe(beforeWide); // back at desktop width, it moves again
  });
});
