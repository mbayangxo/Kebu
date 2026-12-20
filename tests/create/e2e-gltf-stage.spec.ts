/**
 * glTF stage: real three.js renderer in Chrome via the dev-only fixture
 * (app/create/demo/model-fixture). Skips where the fixture isn't served.
 */
import { test, expect, type Page } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/model-fixture`;

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(5000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="model"');
  } catch { return false; }
}

/** Average colour of the rendered canvas centre, from a real screenshot. */
async function centreColour(page: Page) {
  const canvas = page.locator(".ks-gltf canvas");
  const png = (await canvas.screenshot()).toString("base64");
  return page.evaluate(async (data) => {
    const img = new Image(); img.src = `data:image/png;base64,${data}`; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const ctx = c.getContext("2d")!; ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(Math.floor(img.width * 0.4), Math.floor(img.height * 0.4), Math.floor(img.width * 0.2), Math.floor(img.height * 0.2)).data;
    const n = d.length / 4;
    let r = 0, g = 0, b = 0, orange = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; if (d[i] > 180 && d[i] - d[i + 2] > 80) orange++; }
    return { r: r / n, g: g / n, b: b / n, orangeShare: orange / n };
  }, png);
}

test.describe("glTF 3D stage", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `Model fixture not served at ${BASE_URL}`); });

  test("loads a textured GLB with PBR lighting, hotspots and keyboard rotation", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await expect(page.locator(".ks-gltf[data-model-ready=true]")).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole("status")).toHaveCount(0); // loading/error notices gone

    // The checker texture renders: the model centre has real orange texels, not a flat fill.
    await expect.poll(async () => (await centreColour(page)).orangeShare, { timeout: 10000 }).toBeGreaterThan(0.08);

    // Hotspots are projected onto the model and open their card.
    const seat = page.getByRole("button", { name: "Seat fabric" });
    await expect(seat).toBeVisible();
    await seat.click();
    await expect(page.getByRole("dialog", { name: "Seat fabric" })).toContainText("Hand-woven cotton");
    await expect(seat).toHaveAttribute("aria-expanded", "true");

    // Keyboard rotation updates the slider and moves the projected hotspot.
    const slider = page.getByRole("slider", { name: "Rotate 3D model" });
    const before = await page.locator(".ks-hotspot").first().boundingBox();
    await slider.focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
    await expect(slider).toHaveAttribute("aria-valuenow", "34");
    expect(before).not.toBeNull();
    await expect.poll(async () => {
      const after = await page.locator(".ks-hotspot").first().boundingBox();
      return after && before ? Math.abs(after.x - before.x) : 0;
    }).toBeGreaterThan(5);
    expect(errors).toEqual([]);
  });

  test("shows the cover notice instead of a broken canvas when the model is missing", async ({ page }) => {
    await page.route("**/demo/3d/textured-box.glb", (route) => route.fulfill({ status: 404, body: "" }));
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await expect(page.getByRole("status")).toHaveText("Model unavailable · Showing the cover");
  });
});
