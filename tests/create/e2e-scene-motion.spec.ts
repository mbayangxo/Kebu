/**
 * Scroll-driven Scene Studio motion in Chrome (dev-only fixture). Checks that a
 * layer moves with scroll in both directions and that reduced motion shows the
 * final composition with the link usable. Skips where the fixture isn't served.
 */
import { test, expect, type Page } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/scene-fixture`;

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(5000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="scene"');
  } catch { return false; }
}
const left = (page: Page) => page.locator(".ks-layer").first().evaluate((el) => parseFloat((el as HTMLElement).style.left));
async function scrollScene(page: Page, fraction: number) {
  await page.evaluate((f) => {
    const scene = document.querySelector(".kscene") as HTMLElement;
    const top = scene.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, top + (scene.offsetHeight - window.innerHeight) * f);
  }, fraction);
  await page.waitForTimeout(150);
}

test.describe("Scene Studio scroll motion", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `Scene fixture not served at ${BASE_URL}`); });

  test("layers follow scroll forwards and backwards", async ({ page }) => {
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await scrollScene(page, 0);
    const start = await left(page);
    await scrollScene(page, 0.25);
    const quarter = await left(page);
    await scrollScene(page, 0.45);
    const later = await left(page);
    await scrollScene(page, 0.25);
    expect(start).toBeLessThan(quarter);
    expect(quarter).toBeLessThan(later);
    expect(await left(page)).toBeCloseTo(quarter, 0); // reversible
  });

  test("reduced motion shows the final composition and a working link", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await expect.poll(() => left(page)).toBe(90);
    const link = page.getByRole("link", { name: "Music" });
    await expect(link).toHaveAttribute("href", "/create/demo/scene-fixture/music");
    expect(await page.locator(".kscene").evaluate((el) => (el as HTMLElement).style.height)).toBe("");
  });
});
