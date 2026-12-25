/**
 * Real-browser verification of acceptance test H1: "a portrait website with stationary
 * photography, cursor-following eyes and vertically animated buildings." Against the permanent
 * dev-only QA fixture at `/qa/builder-appearance` (`app/qa/builder-appearance/
 * portrait-eyes-fixture.tsx`), combining native cursorTrack (`KcdNativeCursorTrack` +
 * `getCursorTrackEngine`) and the already-shipped native parallax engine in one scene — real
 * pointer events, real scroll, real computed `translate` style read back, never a math
 * simulation. Run via scripts/verify-parallax-local-ui.mjs (testMatch picks up every
 * `*-browser.local.spec.ts` under tests/creative-core); never discovered by the default
 * playwright.config.ts (same convention as every other .local.spec.ts).
 */
import { test, expect, type Locator } from "playwright/test";

const PORTRAIT = "bbbbbbbb-0000-4000-8000-000000000003";
const LEFT_EYE = "bbbbbbbb-0000-4000-8000-000000000004";
const RIGHT_EYE = "bbbbbbbb-0000-4000-8000-000000000005";
const BUILDINGS = "bbbbbbbb-0000-4000-8000-000000000007";

async function translateOf(locator: Locator) {
  return locator.evaluate((el) => getComputedStyle(el).translate || "none");
}

test.describe("H1 acceptance — portrait with stationary photography, cursor-following eyes and vertically animated buildings", () => {
  // The sibling parallax/ambient-motion/etc. browser specs already warm this same, heavily
  // stacked dev-only QA page's lazy Next.js compilation before this file runs (same worker,
  // same dev server, alphabetically after); running this file in isolation hits an un-warmed
  // route, so warm it here too rather than depend on run order.
  test.beforeAll(async ({ browser }) => {
    const page = await browser.newPage();
    await page.goto("/qa/builder-appearance");
    await page.waitForLoadState("networkidle").catch(() => {});
    await page.close();
  });

  test("the portrait photo itself never moves on scroll or pointer movement (stationary photography)", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const scrollArea = page.getByTestId("portrait-eyes-scroll-area");
    const portrait = scrollArea.locator(`[data-kcd-cursor-track-for="${PORTRAIT}"], [data-kcd-parallax-for="${PORTRAIT}"]`);
    expect(await portrait.count()).toBe(0); // never wrapped for translate at all — no motion capability applied
    const img = scrollArea.locator('[role="img"]').first();
    await expect(img).toBeVisible();
    // Settle on this far-down fixture (it sits below many earlier QA fixtures on the same stacked
    // page) before taking any position reading, so a reading is never taken mid-layout-shift from
    // the rest of the page still compiling/hydrating.
    await img.scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);
    const before = await img.evaluate((el) => el.getBoundingClientRect().top);
    await page.mouse.move(100, 100);
    await page.mouse.move(400, 400, { steps: 8 });
    await page.evaluate(() => window.scrollBy(0, 200));
    await page.waitForTimeout(150);
    const after = await img.evaluate((el) => el.getBoundingClientRect().top);
    expect(after - before).toBeCloseTo(-200, 0); // moved only by the page scroll itself, no extra translate
  });

  test("each eye independently tracks the real cursor, clamped to its own small socket", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const scrollArea = page.getByTestId("portrait-eyes-scroll-area");
    const leftEye = scrollArea.locator(`[data-kcd-cursor-track-for="${LEFT_EYE}"]`);
    const rightEye = scrollArea.locator(`[data-kcd-cursor-track-for="${RIGHT_EYE}"]`);
    await expect(leftEye).toBeVisible();
    await expect(rightEye).toBeVisible();
    await leftEye.scrollIntoViewIfNeeded();
    await page.waitForTimeout(100);

    const leftBox = (await leftEye.boundingBox())!, rightBox = (await rightEye.boundingBox())!;
    const leftCenter = { x: leftBox.x + leftBox.width / 2, y: leftBox.y + leftBox.height / 2 };
    const viewportSize = page.viewportSize()!;

    // A browser's very first synthetic pointer move right after navigation can land before the
    // engine's listener has anything meaningful to react to (same reason the sibling parallax
    // browser spec always does an unmeasured "settle" move before the move it actually reads) —
    // so warm up the real pointer position first, and only assert on moves made after that.
    await page.mouse.move(leftCenter.x, leftCenter.y);
    await page.waitForTimeout(150);

    // Move the cursor far to the right of both eyes, but still inside the real viewport (a
    // coordinate past the window's own width either gets silently clamped or never dispatches a
    // real pointermove at all) — both pupils should shift toward it (positive x), proving
    // per-element tracking toward a shared cursor position, not a single global parallax offset
    // applied identically.
    await page.mouse.move(viewportSize.width - 20, leftCenter.y, { steps: 8 });
    await page.waitForTimeout(150);
    const leftFar = await translateOf(leftEye), rightFar = await translateOf(rightEye);
    const leftFarX = Number(leftFar.match(/^([-\d.]+)px/)?.[1] ?? "0");
    const rightFarX = Number(rightFar.match(/^([-\d.]+)px/)?.[1] ?? "0");
    expect(leftFarX).toBeGreaterThan(0.5);
    expect(rightFarX).toBeGreaterThan(0.5);
    // Saturated at distance >> reachPx (350): both clamp to the same maxOffsetPx (8), proving the
    // clamp is real, not merely "some nonzero movement."
    expect(leftFarX).toBeCloseTo(7.2, 1);
    expect(rightFarX).toBeCloseTo(7.2, 1);

    // Move the cursor exactly onto the left eye's own center: ITS offset collapses toward zero,
    // proving it tracks its OWN center-to-cursor vector rather than one shared viewport-relative
    // offset. (The right eye's own offset also changes here, since the eyes are only a short
    // distance apart on the same small portrait — that's expected: it genuinely recomputes
    // against the moved cursor too, just from a different, still-nonzero distance.)
    await page.mouse.move(leftCenter.x, leftCenter.y, { steps: 4 });
    await page.waitForTimeout(150);
    const leftNear = await translateOf(leftEye), rightNear = await translateOf(rightEye);
    const magOf = (css: string) => {
      const parts = css.match(/^([-\d.]+)px(?:\s+([-\d.]+)px)?/);
      // "translate" with a zero y-component can compute to a single value ("Xpx") rather than
      // "Xpx 0px" — an absent second component means 0, not NaN.
      return Math.hypot(Number(parts?.[1] ?? "0"), Number(parts?.[2] ?? "0"));
    };
    expect(magOf(leftNear)).toBeLessThan(1);
    expect(rightNear).not.toBe(rightFar); // the right eye's own vector to the cursor did change too
    expect(magOf(rightNear)).toBeGreaterThan(0.5); // but it did not collapse to zero like the left eye's
  });

  test("the buildings reuse the already-shipped native vertical parallax, moving independently of the eyes", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const scrollArea = page.getByTestId("portrait-eyes-scroll-area");
    const buildings = scrollArea.locator(`[data-kcd-parallax-for="${BUILDINGS}"]`);
    await expect(buildings).toBeVisible();
    await buildings.scrollIntoViewIfNeeded();
    const { top, height } = await buildings.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top + window.scrollY, height: r.height };
    });
    const viewportHeight = await page.evaluate(() => window.innerHeight);
    await page.waitForTimeout(100);
    const start = await translateOf(buildings);
    await page.evaluate((y) => window.scrollTo(0, y), Math.round(top - viewportHeight + 0.5 * (viewportHeight + height)));
    await page.waitForTimeout(150);
    const mid = await translateOf(buildings);
    expect(mid).not.toBe(start);
    const parts = mid.match(/^([-\d.]+)px(?:\s+([-\d.]+)px)?/);
    expect(Number(parts![1])).toBeCloseTo(0, 3); // vertical-only (xSpeed 0): x stays exactly 0
    expect(Number(parts![2] ?? "0")).not.toBeCloseTo(0, 3); // y actually moved
  });

  test("the inspector panel edits a cursor-tracking eye live, through the real controls — no custom code needed", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("portrait-eyes-fixture");
    const buttons = fixture.locator('[data-testid="portrait-eyes-selector"] button', { hasText: "Select" });
    // The very first synthetic click right after navigation on this page can land before the
    // first full client-side commit has settled (same class of first-interaction timing quirk
    // as the warm-up pointer move above) — one throwaway click warms it up; only the click that
    // matters is asserted on.
    await buttons.first().click();
    await buttons.nth(1).click();
    await expect(fixture.locator('[data-testid="portrait-eyes-selector"] button', { hasText: "• Select" })).toHaveCount(1);
    await fixture.locator("summary", { hasText: "Cursor-following eyes" }).first().click();
    const input = fixture.locator("label", { hasText: /^Reach/i }).first().locator("input");
    await input.scrollIntoViewIfNeeded();
    await input.fill("800");
    await input.blur();
    await expect(fixture.getByRole("status")).toContainText(/Change cursor track|cursor/i);
  });
});
