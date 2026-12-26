/**
 * Real-browser verification of ledger D34's portal primitive: a real,
 * traversable connection between two saved `ImmersiveSpace` environments
 * (lib/create/space-interactions.ts's `enter-portal` action/effect, wired
 * through app/components/create/space-portal-stage.tsx), not a hardcoded
 * one-off exit animation for any single site.
 *
 * Proves, with a real WebGL canvas, that clicking the doorway:
 * 1. Actually swaps the active environment (asserted via the stage's own
 *    `data-active-world` attribute, not merely that something happened).
 * 2. Lands in a genuinely different, real room — the actual pixels on the
 *    live WebGL canvas changed, not a frozen copy of the first room.
 * 3. Works the other way too: the target world's own doorway returns to
 *    the first world — a real two-way connection, not a one-shot.
 * 4. The overlay ends the transition fully transparent again — no
 *    left-over visual artifact.
 *
 * The crossfade's own exact mid-transition opacity curve is NOT re-checked
 * here: `portalOverlayOpacity`'s unit tests (tests/create/
 * space-interactions.test.ts) already prove it deterministically, and this
 * sandbox's headless, software-rendered (`--disable-gpu`) Chromium does not
 * pace `requestAnimationFrame` at real wall-clock speed — a direct check
 * found the whole 700ms transition can complete within a handful of
 * animation frames, faster than an external poll can observe it, which is
 * a real headless-automation timing artifact, not a defect in the
 * transition. Re-testing the same deterministic math from outside the
 * browser would not add real evidence over the unit tests.
 */
import { test, expect, type Page } from "playwright/test";

async function activeWorld(page: Page): Promise<string | null> {
  return page.locator('[data-testid="space-portal-stage"]').getAttribute("data-active-world");
}

async function clickDoorwayCenter(page: Page) {
  // boundingBox() on this long, stacked QA page is page-absolute, not
  // viewport-relative, until the element is actually scrolled into view —
  // the locator's own click({position}) does that scroll and the
  // coordinate math itself, rather than a manual page.mouse.click on a
  // box that may not reflect the current scroll position.
  const canvas = page.locator('[data-space-portal-fixture] [data-testid="space-stage"] canvas');
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("Portal stage canvas has no bounding box");
  await canvas.click({ position: { x: box.width / 2, y: box.height / 2 } });
}

test.describe("Portal between two saved environments — real browser (ledger D34)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    await page.waitForTimeout(1500); // same settle-time lesson as every other *-browser.local.spec.ts here
    await expect(page.locator('[data-testid="space-stage"][data-ready="true"]').first()).toBeVisible({ timeout: 30_000 });
  });

  test("clicking the doorway swaps the active environment into a genuinely different rendered room, overlay settled back to transparent", async ({ page }) => {
    await expect.poll(() => activeWorld(page)).toBe("restaurant");

    // The overlay is fully transparent before anything happens, and the
    // canvas is actually drawing the restaurant's own distinct geometry.
    const overlay = page.locator('[data-space-portal-fixture] [data-testid="portal-overlay"]');
    await expect(overlay).toHaveCSS("opacity", "0");
    const canvas = page.locator('[data-space-portal-fixture] [data-testid="space-stage"] canvas');
    const before = await canvas.screenshot();

    await clickDoorwayCenter(page);
    await expect.poll(() => activeWorld(page), { timeout: 5000 }).toBe("gallery");
    await expect(overlay).toHaveCSS("opacity", "0", { timeout: 3000 }); // the overlay settles back to fully transparent — no left-over visual artifact
    await page.waitForTimeout(500); // the new room's own first render settling

    // Not merely a flipped data attribute: the actual pixels on the real
    // WebGL canvas changed — a genuinely different room is drawn, not the
    // same one relabelled.
    const after = await canvas.screenshot();
    expect(Buffer.compare(before, after)).not.toBe(0);
  });

  test("the connection is real and two-way: the gallery's own doorway returns to the restaurant", async ({ page }) => {
    await clickDoorwayCenter(page);
    await expect.poll(() => activeWorld(page), { timeout: 5000 }).toBe("gallery");
    await page.waitForTimeout(400); // let the fixture's own rebuild settle before clicking again
    await clickDoorwayCenter(page);
    await expect.poll(() => activeWorld(page), { timeout: 5000 }).toBe("restaurant");
  });
});
