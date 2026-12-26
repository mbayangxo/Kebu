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

  test.describe("Product Photography: multi-subject masks, the check panel, batch export", () => {
    const MULTI_FIXTURE = `${FIXTURE}?variant=multi`;

    test.beforeAll(async () => {
      if (!(await fixtureServed())) test.skip(true, `Cutout fixture not served at ${BASE_URL} (dev-only route)`);
    });

    async function eraseRect(page: Page, box: { x: number; y: number; width: number; height: number }, nx0: number, ny0: number, nx1: number, ny1: number, lines = 4) {
      for (let line = 0; line <= lines; line++) {
        const ny = ny0 + ((ny1 - ny0) * line) / lines;
        const y = box.y + box.height * ny;
        await page.mouse.move(box.x + box.width * nx0, y);
        await page.mouse.down();
        await page.mouse.move(box.x + box.width * nx1, y, { steps: 6 });
        await page.mouse.up();
      }
    }

    test("isolates two separate subjects into their own masks and batch-exports both as distinct PNGs", async ({ page }) => {
      const errors: string[] = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(MULTI_FIXTURE, { waitUntil: "networkidle" });

      const dialog = page.getByRole("dialog", { name: "Cut out a photo" });
      await expect(dialog).toBeVisible();
      // Square (top-left) center ≈ (0.15, 0.15); ellipse center ≈ (0.5, 0.567).
      expect(await alphaAt(page, 0.15, 0.15)).toBe(255);
      expect(await alphaAt(page, 0.5, 0.567)).toBe(255);

      // Isolating all foreground from the backdrop keeps BOTH shapes — that's
      // exactly why a second, independent subject is needed to separate them.
      await dialog.getByRole("button", { name: "Remove plain background" }).click();
      await expect(dialog.locator("[data-cutout-status=success]")).toContainText("Backdrop removed");
      expect(await alphaAt(page, 0.02, 0.02)).toBe(0); // backdrop gone
      expect(await alphaAt(page, 0.15, 0.15)).toBe(255); // square still kept
      expect(await alphaAt(page, 0.5, 0.567)).toBe(255); // ellipse still kept

      // Add Subject 2 as a copy of Subject 1's current (both-shapes-kept) mask.
      await dialog.getByRole("button", { name: "+ Add subject" }).click();
      await expect(dialog.getByRole("button", { name: "Subject 2", pressed: true })).toBeVisible();

      // Back on Subject 1: erase the square, keep only the ellipse.
      await dialog.getByRole("button", { name: "Subject 1", exact: true }).click();
      await dialog.getByRole("button", { name: "Erase", exact: true }).click();
      const box = (await dialog.locator("canvas").boundingBox())!;
      await eraseRect(page, box, 0.03, 0.03, 0.26, 0.26);
      expect(await alphaAt(page, 0.15, 0.15)).toBe(0); // square erased from Subject 1
      expect(await alphaAt(page, 0.5, 0.567)).toBe(255); // ellipse untouched

      // On Subject 2: erase the ellipse, keep only the square — independent
      // of whatever Subject 1's mask now looks like.
      await dialog.getByRole("button", { name: "Subject 2", exact: true }).click();
      await eraseRect(page, box, 0.28, 0.17, 0.72, 0.97, 10);
      expect(await alphaAt(page, 0.5, 0.567)).toBe(0); // ellipse erased from Subject 2
      expect(await alphaAt(page, 0.15, 0.15)).toBe(255); // square untouched — proves masks are independent

      // Rename Subject 2, then run its own product-photo check.
      await dialog.getByRole("button", { name: 'Rename "Subject 2"' }).click();
      const renameInput = dialog.getByLabel("Rename this subject");
      await renameInput.fill("Green square");
      await renameInput.press("Enter");
      await expect(dialog.getByRole("button", { name: "Green square", pressed: true })).toBeVisible();

      await dialog.getByRole("button", { name: 'Check "Green square"' }).click();
      const report = dialog.locator("[data-product-photo-report]");
      await expect(report).toContainText("Ready");

      // Batch export both — no confirm dialog should fire (no blockers, only
      // the expected small-cutout warning on each 60×70-ish subject).
      page.on("dialog", (d) => { errors.push(`unexpected confirm: ${d.message()}`); void d.dismiss(); });
      await dialog.getByRole("button", { name: /Batch export all 2 subjects/ }).click();
      await expect(dialog).toBeHidden();

      const savedCount = page.locator("[data-saved-count]");
      await expect(savedCount).toHaveAttribute("data-saved-count", "2");
      await expect(page.locator("[data-saved-cutout]")).toHaveCount(2);
      expect(errors).toEqual([]);
    });

    test("confirms before exporting when a subject's mask is effectively empty, and skips only that one", async ({ page }) => {
      await page.goto(MULTI_FIXTURE, { waitUntil: "networkidle" });
      const dialog = page.getByRole("dialog", { name: "Cut out a photo" });
      // Subject 2 starts fully kept (a fresh copy of the untouched photo).
      await dialog.getByRole("button", { name: "+ Add subject" }).click();
      await dialog.getByRole("button", { name: "Erase", exact: true }).click();
      const box = (await dialog.locator("canvas").boundingBox())!;
      // Erase almost the entire canvas — well past the "nearly empty" threshold.
      // Start inside the canvas and overlap the 24px brush at any viewport height.
      await eraseRect(page, box, 1 / box.width, 1 / box.height, 1 - 1 / box.width, 1 - 1 / box.height, Math.ceil(box.height / 16));
      await expect.poll(() => alphaAt(page, 0.5, 0.5)).toBe(0);

      let confirmed = false;
      page.once("dialog", (d) => { confirmed = true; void d.accept(); });
      await dialog.getByRole("button", { name: /Batch export all 2 subjects/ }).click();
      await expect(dialog).toBeHidden();
      expect(confirmed).toBe(true);

      // Only Subject 1 (never touched, still the full photo minus nothing) saved.
      await expect(page.locator("[data-saved-count]")).toHaveAttribute("data-saved-count", "1");
    });
  });
});

test("automatic selection accepts the working image, supports undo and preserves edits on failure", async ({ page }) => {
  await page.goto(FIXTURE, { waitUntil: "networkidle" });
  const dialog = page.getByRole("dialog", { name: "Cut out a photo" });
  const maskPngBase64 = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 400;
    c.height = 300;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "black";
    ctx.fillRect(0, 0, 400, 300);
    ctx.fillStyle = "white";
    ctx.fillRect(90, 60, 220, 180);
    return c.toDataURL().split(",")[1];
  });
  await page.route("**/api/create/segment", async route => {
    const data = route.request().postDataJSON();
    expect(data.imageUrl).toMatch(/^data:image\/png;base64,/);
    if (data.mode === "point") expect(data.point.x).toBeCloseTo(200, -1);
    await route.fulfill({ json: { width: 400, height: 300, maskPngBase64 } });
  });
  await dialog.getByRole("button", { name: "Select portrait" }).click();
  await expect.poll(() => alphaAt(page, 0.02, 0.02)).toBe(0);
  await dialog.getByRole("button", { name: /Undo/i }).click();
  await expect.poll(() => alphaAt(page, 0.02, 0.02)).toBe(255);
  await dialog.getByRole("button", { name: "Select object" }).click();
  await dialog.locator("canvas").click();
  await expect.poll(() => alphaAt(page, 0.02, 0.02)).toBe(0);
  await page.route("**/api/create/segment/salient", route => route.fulfill({ status: 503 }));
  await dialog.getByRole("button", { name: "Select main subject" }).click();
  await expect(dialog.locator("[data-cutout-status=error]")).toContainText("Selection unavailable");
  expect(await alphaAt(page, 0.02, 0.02)).toBe(0);
  expect(await alphaAt(page, 0.5, 0.5)).toBe(255);
});
