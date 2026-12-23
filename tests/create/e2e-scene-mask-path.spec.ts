/**
 * Scene Studio masks and authored curved motion paths, in Chrome via the
 * dev-only scene-mask-path-fixture: a stationary layer whose clip-path
 * animates with scroll (mask reveal), and a layer whose position follows an
 * authored quadratic Bézier instead of a straight line, compared against a
 * plain straight-line layer over the same x range.
 */
import { test, expect, type Page } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/scene-mask-path-fixture`;

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(8000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="scene-mask-path"');
  } catch { return false; }
}
async function scrollScene(page: Page, fraction: number) {
  await page.evaluate((f) => {
    const scene = document.querySelector(".kscene") as HTMLElement;
    const top = scene.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, top + (scene.offsetHeight - window.innerHeight) * f);
  }, fraction);
  await page.waitForTimeout(150);
}
const layer = (page: Page, label: string) => page.locator(`.ks-layer:has(img[alt="${label}"])`);
const clipPath = (loc: ReturnType<typeof layer>) => loc.evaluate((el) => (el as HTMLElement).style.clipPath);

test.describe("Scene Studio masks and curved motion paths", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `scene-mask-path fixture not served at ${BASE_URL}`); });

  test("a masked layer's clip-path tracks its mask-reveal keyframes with scroll", async ({ page }) => {
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    const masked = layer(page, "Masked portrait");
    await scrollScene(page, 0);
    expect(await clipPath(masked)).toBe("circle(0% at 50% 50%)");
    await scrollScene(page, 0.5);
    expect(await clipPath(masked)).toBe("circle(50% at 50% 50%)");
    await scrollScene(page, 1);
    expect(await clipPath(masked)).toBe("circle(100% at 50% 50%)");
    // Reversible, same as every other track property.
    await scrollScene(page, 0.5);
    expect(await clipPath(masked)).toBe("circle(50% at 50% 50%)");
  });

  test("an authored curved path lands off the straight-line midpoint but still meets both endpoints", async ({ page }) => {
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    const curved = layer(page, "Curved path");
    const straight = layer(page, "Straight path");

    await scrollScene(page, 0);
    expect(await curved.evaluate((el) => (el as HTMLElement).style.left)).toBe("10%");
    expect(await straight.evaluate((el) => (el as HTMLElement).style.left)).toBe("10%");

    await scrollScene(page, 1);
    expect(await curved.evaluate((el) => (el as HTMLElement).style.left)).toBe("90%");
    expect(await straight.evaluate((el) => (el as HTMLElement).style.left)).toBe("90%");

    await scrollScene(page, 0.5);
    const curvedLeft = await curved.evaluate((el) => parseFloat((el as HTMLElement).style.left));
    const curvedTop = await curved.evaluate((el) => parseFloat((el as HTMLElement).style.top));
    const straightLeft = await straight.evaluate((el) => parseFloat((el as HTMLElement).style.left));
    expect(straightLeft).toBeCloseTo(50, 0); // plain linear midpoint of 10 -> 90
    expect(curvedLeft).toBeCloseTo(65, 0); // quadratic Bézier midpoint toward the (80,10) control point
    expect(curvedTop).toBeCloseTo(30, 0);
    expect(curvedLeft).not.toBeCloseTo(straightLeft, 0);
  });

  test("reduced motion still shows the masked layer's final, fully-revealed composition", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    const masked = layer(page, "Masked portrait");
    expect(await clipPath(masked)).toBe("circle(100% at 50% 50%)");
  });
});
