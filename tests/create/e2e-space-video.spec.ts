/**
 * Flythrough video export from a 3D space in the editor (dev-only space
 * fixture, Media gallery preset): records a real MediaRecorder video of the
 * camera flying through every chapter, reusing the same eased motion the
 * live chapter navigation uses, and leaves the live, on-page view working
 * normally afterwards.
 */
import { test, expect, type Page } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/space-fixture?preset=gallery`;

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(8000), redirect: "manual" });
    return res.status === 200;
  } catch { return false; }
}
async function open(page: Page) {
  await page.goto(FIXTURE, { waitUntil: "networkidle" });
  await expect(page.getByTestId("space-stage")).toHaveAttribute("data-ready", "true", { timeout: 120_000 });
  const panel = page.getByTestId("space-video-render");
  await panel.locator("summary").click();
  return panel;
}

test.describe("3D space flythrough video export", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `space fixture not served at ${BASE_URL}`); });
  test.slow();

  test("records a real, playable video across every chapter and restores the live view afterwards", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const panel = await open(page);
    const canvas = page.getByTestId("space-stage").locator("canvas");

    await panel.getByLabel("Video width").fill("320");
    await panel.getByLabel("Video height").fill("240");
    await panel.getByLabel("Seconds per chapter").fill("0.5");
    await panel.getByRole("button", { name: "Record flythrough" }).click();

    // Gallery preset has 4 chapters: 3 flights (1.4s eased each) + 4 holds (0.5s each) = ~6.2s real time.
    await expect(panel.getByRole("status")).toHaveText(/Video ready \(/, { timeout: 30_000 });

    const video = panel.locator("video");
    await expect(video).toBeVisible();
    const src = await video.getAttribute("src");
    expect(src).toMatch(/^blob:/);

    // Decode it for real: a genuine recording reports plausible dimensions and duration, not 0/NaN.
    const meta = await video.evaluate((el: HTMLVideoElement) => new Promise<{ w: number; h: number; duration: number }>((resolve, reject) => {
      if (el.readyState >= 1) return resolve({ w: el.videoWidth, h: el.videoHeight, duration: el.duration });
      el.addEventListener("loadedmetadata", () => resolve({ w: el.videoWidth, h: el.videoHeight, duration: el.duration }), { once: true });
      el.addEventListener("error", () => reject(new Error("video failed to decode")), { once: true });
    }));
    expect(meta.w).toBe(320);
    expect(meta.h).toBe(240);
    expect(meta.duration).toBeGreaterThan(3); // well under the ~6.2s target, well over a corrupt/empty clip
    expect(meta.duration).toBeLessThan(15);

    await expect(panel.getByRole("link", { name: "Download" })).toHaveAttribute("download", /flythrough\.webm$/);
    // Without a saved site, saving to the library is unavailable (same rule as still renders).
    await expect(panel.getByRole("button", { name: "Save to library" })).toBeDisabled();

    // The on-page canvas goes back to its own on-page resolution (not stuck at the
    // recording's 320×240), and the live loop resumes driving it (the `recording`
    // guard was released) — chapter navigation still works after a recording.
    await expect.poll(() => canvas.evaluate((c: HTMLCanvasElement) => [c.width - Math.round(c.clientWidth * devicePixelRatio), c.height - Math.round(c.clientHeight * devicePixelRatio)]), { timeout: 15_000 }).toEqual([0, 0]);
    const heading = page.locator(".kebu-space-console h3");
    await expect(heading).toHaveText("The gallery");
    await page.getByRole("button", { name: "Next →" }).click();
    await expect(heading).toHaveText("Desk", { timeout: 15_000 });
  });
});
