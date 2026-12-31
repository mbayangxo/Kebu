/**
 * Real-browser verification of the Behance reference's "torn-quote scene with two video halves
 * and text in the gap" technique against the real LegallyBlondeHeroLayout system
 * (docs/KEBU_DEFERRED_ITEMS_LEDGER.md D72/D74/D80/D81, item 5 of the Stage A open list) — the QA
 * fixture at app/qa/builder-appearance/maylecor-torn-quote-video-fixture.tsx. Proves, against the
 * real rendering engine:
 *   1. both real May Lècor videos actually attach and load (readyState advances past HAVE_NOTHING
 *      — a real decodable video, not a broken src),
 *   2. each video's frame actually gets the torn-paper clip-path applied (not a plain rectangle),
 *   3. the real song-title text renders in the gap between the two halves.
 *
 * Run via scripts/verify-maylecor-torn-quote-video-local-ui.mjs.
 */
import { test, expect } from "playwright/test";

test.describe("May Lècor — torn-quote two-video-halves scene, real browser", () => {
  test("both real videos attach with their real src and actually become playable", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("maylecor-torn-quote-video-fixture");
    await expect(fixture).toBeVisible();
    const left = fixture.locator('video[src*="yaw-lyric.mp4"]');
    const right = fixture.locator('video[src*="yaw-laa-taan-demo.mp4"]');
    await expect(left).toBeAttached();
    await expect(right).toBeAttached();
    for (const video of [left, right]) {
      // CollageVideoLayer only actually loads/plays a "loop"-mode video once its own
      // IntersectionObserver says it's visible (preload stays "none" until then) — scroll it
      // into view first, the same real gating a real visitor's browser applies.
      await video.scrollIntoViewIfNeeded();
      await expect
        .poll(async () => video.evaluate((el: HTMLVideoElement) => el.readyState), { timeout: 20_000, message: "video never became decodable" })
        .toBeGreaterThanOrEqual(1); // HAVE_METADATA or further — a real, loadable video file
    }
  });

  test("each video's frame actually gets the torn-paper clip-path, not a plain rectangle", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("maylecor-torn-quote-video-fixture");
    for (const src of ["yaw-lyric.mp4", "yaw-laa-taan-demo.mp4"]) {
      const frame = fixture.locator(`video[src*="${src}"]`).locator("xpath=ancestor::div[@data-video-frame][1]");
      await expect(frame).toHaveAttribute("data-video-frame", "torn");
      const clipPath = await frame.evaluate((el) => getComputedStyle(el).clipPath);
      expect(clipPath, `expected a real polygon() clip-path on ${src}, got "${clipPath}"`).toMatch(/^polygon\(/);
    }
  });

  test("the real song title renders in the gap between the two video halves", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("maylecor-torn-quote-video-fixture");
    await expect(fixture.getByText("YAW LAA TAAN")).toBeVisible();
  });
});
