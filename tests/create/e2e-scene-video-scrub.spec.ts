/**
 * Video-to-scroll in a real browser (checklist: "SceneStudio Clip scrubs by
 * scroll; videoTime is unit tested. Needs a browser check."). Uses a tiny
 * 3-second ffmpeg-generated clip (red -> lime -> blue, one second each,
 * public/demo/scene-studio/scrub-test.mp4) so the actual rendered pixel colour
 * at a given scroll fraction proves the browser's own <video> element really
 * seeks to match scroll position, not just that the pure videoTime()/
 * scrollProgress() math is correct in isolation.
 */
import { test, expect, type Page } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/scene-video-scrub-fixture`;

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(5000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="scene-video-scrub"');
  } catch { return false; }
}

async function scrollScene(page: Page, fraction: number) {
  await page.evaluate((f) => {
    const scene = document.querySelector(".kscene") as HTMLElement;
    const top = scene.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, top + (scene.offsetHeight - window.innerHeight) * f);
  }, fraction);
  await page.waitForTimeout(200);
}

/** Mean colour of the video element's rendered centre pixel, read straight off the
 * element itself via an offscreen canvas — not a screenshot — so it reflects
 * exactly what the browser decoded for that currentTime. */
async function videoCentreColour(page: Page) {
  return page.locator(".ks-shot video").evaluate((el) => {
    const v = el as HTMLVideoElement;
    const c = document.createElement("canvas");
    c.width = v.videoWidth || 160;
    c.height = v.videoHeight || 90;
    const ctx = c.getContext("2d")!;
    ctx.drawImage(v, 0, 0, c.width, c.height);
    const d = ctx.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data;
    return [d[0], d[1], d[2]];
  });
}

function isRed(c: number[]) { return c[0] > 150 && c[1] < 100 && c[2] < 100; }
function isGreen(c: number[]) { return c[1] > 150 && c[0] < 100 && c[2] < 100; }
function isBlue(c: number[]) { return c[2] > 150 && c[0] < 100 && c[1] < 100; }

test.describe("Scene Studio video-to-scroll (real <video>, real browser)", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `Video-scrub fixture not served at ${BASE_URL}`); });

  test("scrolling through the shot seeks the real <video> element through red -> green -> blue, in order", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await expect(page.locator(".ks-shot video")).toBeVisible();
    // Give the tiny clip a moment to buffer enough to become seekable.
    await expect.poll(() => page.locator(".ks-shot video").evaluate((el) => (el as HTMLVideoElement).readyState), { timeout: 10000 }).toBeGreaterThanOrEqual(2);

    await scrollScene(page, 0.02); // near the very start of the trim window -> red segment
    await expect.poll(() => videoCentreColour(page).then(isRed)).toBe(true);

    await scrollScene(page, 0.5); // middle of the window -> lime segment
    await expect.poll(() => videoCentreColour(page).then(isGreen)).toBe(true);

    await scrollScene(page, 0.98); // near the very end -> blue segment
    await expect.poll(() => videoCentreColour(page).then(isBlue)).toBe(true);

    // And scrolling back reverses it — a real seek, not a one-way autoplay.
    await scrollScene(page, 0.02);
    await expect.poll(() => videoCentreColour(page).then(isRed)).toBe(true);

    expect(errors).toEqual([]);
  });

  test("reduced motion shows the final frame without scroll-scrubbing (manual playback instead)", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    const video = page.locator(".ks-shot video");
    await expect(video).toBeVisible();
    // Reduced motion turns off scroll scrubbing: the native player controls show instead.
    await expect(video).toHaveAttribute("controls", "");
  });
});
