/**
 * Cutout Studio: real component in a real browser via the dev-only fixture
 * (app/create/demo/cutout-fixture). Skips where the fixture isn't served
 * (deployed previews and production 404 or redirect it).
 */
import { test, expect, type Page } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/cutout-fixture`;

async function fixtureServed() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(5000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="cutout"');
  } catch {
    return false;
  }
}

/** Alpha at a fraction of the canvas, read from the rendered pixels. */
async function alphaAt(page: Page, fx: number, fy: number) {
  return page.locator("[data-cutout-studio] canvas").evaluate((c: HTMLCanvasElement, [x, y]) => {
    const ctx = c.getContext("2d")!;
    return ctx.getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data[3];
  }, [fx, fy] as const);
}

test.describe("Cutout Studio", () => {
  test.beforeAll(async () => {
    if (!(await fixtureServed())) test.skip(true, `Cutout fixture not served at ${BASE_URL} (dev-only route)`);
  });

  for (const viewport of [{ name: "desktop", width: 1280, height: 860 }, { name: "tablet", width: 820, height: 1180 }, { name: "phone", width: 390, height: 844 }]) {
    test(`removes a plain backdrop, refines, undoes and saves a trimmed transparent PNG (${viewport.name})`, async ({ page }) => {
      const errors: string[] = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(e.message));
      await page.setViewportSize(viewport);
      await page.goto(FIXTURE, { waitUntil: "networkidle" });

      const dialog = page.getByRole("dialog", { name: "Cut out a photo" });
      await expect(dialog).toBeVisible();
      await expect(dialog.locator("canvas")).toBeVisible();
      expect(await alphaAt(page, 0.02, 0.02)).toBe(255);

      await dialog.getByRole("button", { name: "Remove plain background" }).click();
      await expect(dialog.locator("[data-cutout-status=success]")).toContainText("Backdrop removed");
      expect(await alphaAt(page, 0.02, 0.02)).toBe(0);          // backdrop gone
      expect(await alphaAt(page, 0.5, 0.75)).toBe(255);         // subject kept
      expect(await alphaAt(page, 0.5, 0.533)).toBe(255);        // enclosed pink detail kept

      // Erase a stroke across the subject, then undo it.
      await dialog.getByRole("button", { name: "Erase", exact: true }).click();
      const box = (await dialog.locator("canvas").boundingBox())!;
      await page.mouse.move(box.x + box.width * 0.44, box.y + box.height * 0.8);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.56, box.y + box.height * 0.8, { steps: 6 });
      await page.mouse.up();
      expect(await alphaAt(page, 0.5, 0.8)).toBe(0);
      await page.keyboard.press("Control+z");
      expect(await alphaAt(page, 0.5, 0.8)).toBe(255);

      // Wand restore brings the backdrop back from a single click.
      await dialog.getByRole("button", { name: "Wand restore" }).click();
      await page.mouse.click(box.x + 6, box.y + 6);
      expect(await alphaAt(page, 0.02, 0.02)).toBe(255);
      await dialog.getByRole("button", { name: "Undo" }).click();
      expect(await alphaAt(page, 0.02, 0.02)).toBe(0);

      await dialog.getByRole("button", { name: "Save cutout" }).click();
      await expect(dialog).toBeHidden();
      const saved = page.locator("[data-saved-cutout] img");
      await expect(saved).toBeVisible();
      const result = await saved.evaluate(async (img: HTMLImageElement) => {
        await img.decode();
        const c = document.createElement("canvas");
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        const ctx = c.getContext("2d")!;
        ctx.drawImage(img, 0, 0);
        const corner = ctx.getImageData(0, 0, 1, 1).data[3];
        const centre = ctx.getImageData(Math.floor(c.width / 2), Math.floor(c.height * 0.7), 1, 1).data[3];
        return { width: c.width, height: c.height, corner, centre };
      });
      // Ellipse 160×220 plus 4px padding, trimmed out of a 400×300 photo.
      expect(result.width).toBeGreaterThanOrEqual(166);
      expect(result.width).toBeLessThanOrEqual(172);
      expect(result.height).toBeGreaterThanOrEqual(226);
      expect(result.height).toBeLessThanOrEqual(232);
      expect(result.corner).toBe(0);
      expect(result.centre).toBe(255);
      expect(errors).toEqual([]);
    });
  }

  test("is keyboard operable and closes on Escape", async ({ page }) => {
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    const dialog = page.getByRole("dialog", { name: "Cut out a photo" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "Save cutout" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });
});
