/**
 * Real-browser VIDEO recordings of May Lècor's actual scroll choreography, as a real visitor
 * would experience it — not a math simulation, not a screenshot. Three separate recordings:
 *
 *   1. The real home page (app/create/demo/maylecor-fixture?page=home) — the real SiteRenderer
 *      component tree for May's actual seeded hero/collage composition.
 *   2. The torn-paper biography-wipe scene QA fixture (/qa/builder-appearance) — the new native
 *      parallax/pin scene built on May's real "About May Lècor" text, not yet merged into her
 *      live About page content (see lib/create/maylecor-biography-scene.ts).
 *   3. The incoming-copy-panel QA fixture (/qa/builder-appearance) — the real decomposed hero
 *      with the title exiting left and real copy entering from the right, plus the real
 *      recreated nav/social (see lib/create/maylecor-hero-copy-panel.ts).
 *
 * Run via scripts/record-maylecor-scroll-local.mjs, which enables Playwright's built-in video
 * recording (`use: { video: "on" }`) and prints each saved .webm path on completion. Never
 * discovered by the default playwright.config.ts (same convention as every other .local.spec.ts).
 */
import { test } from "playwright/test";

async function slowScroll(page: import("playwright/test").Page, totalPx: number, stepPx = 90, pauseMs = 220) {
  let scrolled = 0;
  while (scrolled < totalPx) {
    await page.mouse.wheel(0, stepPx);
    scrolled += stepPx;
    await page.waitForTimeout(pauseMs);
  }
}

test.describe("May Lècor — real scroll choreography recordings", () => {
  test("home page: the real hero/collage scroll parallax, as a visitor would see it", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/create/demo/maylecor-fixture?page=home", { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    const height = await page.evaluate(() => document.body.scrollHeight);
    await slowScroll(page, Math.max(0, height - 900));
    await page.waitForTimeout(400);
    // Scroll back up through the release/reverse direction too.
    await page.mouse.wheel(0, -(height - 900));
    await page.waitForTimeout(600);
  });

  test("biography-wipe scene: the real native-parallax pin/rise, as a visitor would see it", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    // Not "networkidle": this QA page's phone-frame iframe and other fixtures keep some
    // background activity going, so "networkidle" never settles — the same reason the existing
    // maylecor-biography-scene-browser.local.spec.ts uses the (default) "load" wait instead.
    await page.goto("/qa/builder-appearance", { waitUntil: "load" });
    const scene = page.getByTestId("maylecor-biography-scroll-area");
    await scene.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    const box = await scene.boundingBox();
    const sceneHeight = box ? box.height + 1200 : 2400; // the two stand-in sections + the pinned scene
    await slowScroll(page, sceneHeight, 70, 200);
    await page.waitForTimeout(500);
  });

  test("incoming copy panel: the real title-exits-left / copy-enters-right duet, as a visitor would see it", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/qa/builder-appearance", { waitUntil: "load" });
    const scene = page.getByTestId("maylecor-hero-copy-panel-scroll-area");
    // This fixture sits far down a long QA page stacking many other fixtures above it — scroll
    // directly to just above it rather than scrollIntoViewIfNeeded (unreliable here for a
    // non-pinned parallax element this deep in the page; see the browser spec's own note).
    const top = await scene.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    await page.evaluate((y) => window.scrollTo(0, Math.max(0, y - 300)), top);
    await page.waitForTimeout(600); // let the shared parallax engine (registered across every fixture on this page) settle
    const box = await scene.boundingBox();
    const sceneHeight = box ? box.height + 600 : 1800;
    await slowScroll(page, sceneHeight, 60, 220);
    await page.waitForTimeout(500);
  });
});
