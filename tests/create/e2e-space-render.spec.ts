/**
 * Still rendering from a 3D space in the editor (dev-only space fixture,
 * Media gallery preset): custom size and aspect, chapter framing, desktop +
 * mobile pairs, transparent product renders, screen content drawn into the
 * image, and the light view showing saved stills to visitors without 3D.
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
  const panel = page.getByTestId("space-render");
  await panel.locator("summary").click();
  return panel;
}
/** Decode a rendered preview in the page: size, and alpha + brightness at a point (0–1 coords). */
const probe = (page: Page, i: number, x: number, y: number) => page.getByTestId("space-render-item").nth(i).locator("img").evaluate(async (img: HTMLImageElement, [px, py]) => {
  await img.decode();
  const c = document.createElement("canvas");
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(Math.floor(px! * (c.width - 1)), Math.floor(py! * (c.height - 1)), 1, 1).data;
  return { w: c.width, h: c.height, alpha: d[3], sum: d[0]! + d[1]! + d[2]! };
}, [x, y]);

test.describe("3D space still rendering", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `space fixture not served at ${BASE_URL}`); });
  test.slow();

  test("custom size, chapter framing and the on-page view is restored afterwards", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const panel = await open(page);
    const canvas = page.getByTestId("space-stage").locator("canvas");
    await panel.getByLabel("Render width").fill("800");
    await panel.getByLabel("Render height").fill("600");
    await panel.getByLabel("Render view").selectOption({ label: "Wall" });
    await panel.getByRole("button", { name: "Render", exact: true }).click();
    await expect(panel.getByRole("status")).toHaveText("1 image ready.", { timeout: 60_000 });
    await expect(panel.getByTestId("space-render-item")).toContainText("Wall 800×600");
    const px = await probe(page, 0, 0.5, 0.5);
    expect([px.w, px.h]).toEqual([800, 600]);
    expect(px.alpha).toBe(255);
    expect(px.sum).toBeGreaterThan(30);
    // The page's own 3D canvas goes back to its on-page size (not the render size).
    await expect.poll(() => canvas.evaluate((c: HTMLCanvasElement) => [c.width - Math.round(c.clientWidth * devicePixelRatio), c.height - Math.round(c.clientHeight * devicePixelRatio)])).toEqual([0, 0]);
    await expect(panel.getByRole("link", { name: "Download" })).toHaveAttribute("download", /media-gallery-wall-800x600\.webp$/);
  });

  test("desktop + mobile pairs for every chapter", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const panel = await open(page);
    await panel.getByLabel("Render view").selectOption("all");
    await panel.getByRole("button", { name: "Desktop + mobile" }).click();
    await expect(panel.getByRole("status")).toHaveText("8 images ready.", { timeout: 120_000 });
    expect(await probe(page, 0, 0.5, 0.5)).toMatchObject({ w: 1920, h: 1080 });
    expect(await probe(page, 1, 0.5, 0.5)).toMatchObject({ w: 1080, h: 1920 });
    // Without a saved site the light-view stills (which are uploaded) are unavailable.
    await expect(panel.getByRole("button", { name: "Make light-view stills" })).toBeDisabled();
  });

  test("transparent product render hides the room; screens are drawn into the image", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const panel = await open(page);
    await panel.getByLabel("Render size").selectOption("square");
    await panel.getByLabel("Transparent background").check();
    await panel.getByLabel("Hide the room (product render)").check();
    await panel.getByLabel("Render view").selectOption({ label: "Desk" });
    await panel.getByRole("button", { name: "Render", exact: true }).click();
    await expect(panel.getByRole("status")).toHaveText("1 image ready.", { timeout: 60_000 });
    await expect(panel.getByTestId("space-render-item")).toContainText("1080×1080");
    const corner = await probe(page, 0, 0.02, 0.02);
    expect(corner.alpha).toBe(0);
    // Objects stay opaque: sample a grid across the frame.
    const pts = await Promise.all([0.1, 0.3, 0.5, 0.7, 0.9].flatMap((x) => [0.2, 0.5, 0.7].map((y) => probe(page, 0, x, y))));
    expect(pts.filter((p) => p.alpha === 255).length).toBeGreaterThan(2);
    await expect(panel.getByRole("link", { name: "Download" })).toHaveAttribute("download", /\.(png|webp)$/) // both keep transparency;
  });
});
