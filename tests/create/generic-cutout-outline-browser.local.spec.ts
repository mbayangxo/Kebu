/**
 * D79's real finding: Silhouette Outline only ever existed as a live SVG filter on the
 * May Lècor hero's own layers — a real customer following Cutout Studio's documented
 * path (D77) had no discoverable, portable way to apply an outline to their own
 * cutout. This proves, against the real running Cutout Studio component (not a
 * synthetic prop shape), that the baked generic outline (lib/create/baked-outline.ts)
 * is actually reachable and actually changes the saved pixels:
 *   1. the outline control is off by default and its sub-controls are hidden until enabled,
 *   2. turning it on and setting a real color/thickness actually changes the rendered preview
 *      canvas's own pixels at the silhouette's edge (a real pixel probe, not a DOM assertion),
 *   3. saving produces a PNG whose exported pixels, decoded back, carry that same outline color
 *      at the edge — the capability survives the actual save path, not just the live preview.
 *
 * Run via scripts/verify-generic-cutout-outline-local-ui.mjs (same conventions as
 * verify-maylecor-decorative-cutouts-local-ui.mjs).
 */
import { test, expect } from "playwright/test";

/** React controlled <input type="range"> needs the native value setter, not a plain
 *  `.value =`, for its change to be seen as real input — same quirk documented by every
 *  other spec in this repo that drives a native range input under React. */
async function setRange(locator: import("playwright/test").Locator, value: number) {
  await locator.evaluate((el: HTMLInputElement, v: number) => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
    setter.call(el, String(v));
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
}

/** The outline checkbox lives in Cutout Studio's scrollable aside and starts
 *  below a 720px Playwright viewport. Scroll it into the studio, then click. */
async function enableOutline(dialog: import("playwright/test").Locator) {
  const checkbox = dialog.locator('input[type="checkbox"][aria-label="Add an outline to this cutout"]');
  await checkbox.scrollIntoViewIfNeeded();
  await checkbox.click();
  await expect(checkbox).toBeChecked();
}

test.describe("Generic Cutout Studio — baked outline, real browser (D79)", () => {
  test("the outline control is off by default; its sub-controls only appear once enabled", async ({ page }) => {
    await page.goto("/qa/generic-cutout-outline");
    const fixture = page.getByTestId("generic-cutout-outline-fixture");
    const dialog = fixture.locator("[data-cutout-studio]");
    await expect(dialog).toBeVisible();
    // Cutout Studio only mounts its canvas after the source PNG decodes.
    await expect(dialog.locator("canvas")).toBeVisible({ timeout: 30000 });
    const checkbox = dialog.locator('input[type="checkbox"][aria-label="Add an outline to this cutout"]');
    await expect(checkbox).not.toBeChecked();
    await expect(dialog.locator('input[type="color"][aria-label="Outline color"]')).toHaveCount(0);
    await enableOutline(dialog);
    await expect(dialog.locator('input[type="color"][aria-label="Outline color"]')).toBeVisible();
    await expect(dialog.getByText("Solid")).toBeVisible();
    await expect(dialog.getByText("Zigzag")).toBeVisible();
  });

  test("enabling the outline actually repaints the live preview canvas with the chosen color at the subject's edge", async ({ page }) => {
    await page.goto("/qa/generic-cutout-outline");
    const dialog = page.getByTestId("generic-cutout-outline-fixture").locator("[data-cutout-studio]");
    const canvas = dialog.locator("canvas");
    await expect(canvas).toBeVisible({ timeout: 30000 });

    const before = await canvas.evaluate((el: HTMLCanvasElement) => {
      const ctx = el.getContext("2d")!;
      // Top-center of the canvas: outside the subject in this real photo, where a
      // real "outside" outline ring would paint.
      const { data } = ctx.getImageData(Math.floor(el.width / 2), 2, 1, 1);
      return Array.from(data);
    });
    expect(before[3]).toBe(0); // fully transparent before any outline is enabled

    await enableOutline(dialog);
    await setRange(dialog.locator('label:has-text("Thickness") input[type="range"]'), 18);
    await dialog.locator('input[type="color"][aria-label="Outline color"]').evaluate((el: HTMLInputElement) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(el, "#00ff00");
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await page.waitForTimeout(300);

    const after = await canvas.evaluate((el: HTMLCanvasElement) => {
      const ctx = el.getContext("2d")!;
      const { data } = ctx.getImageData(Math.floor(el.width / 2), 2, 1, 1);
      return Array.from(data);
    });
    expect(after[3]).toBeGreaterThan(0); // the ring now reaches this pixel
    expect(after[1]).toBeGreaterThan(after[0]); // green channel now dominant over red
    expect(after[1]).toBeGreaterThan(after[2]); // and over blue
  });

  test("saving with the outline enabled produces a PNG whose own pixels carry the outline color at the edge", async ({ page }) => {
    await page.goto("/qa/generic-cutout-outline");
    const fixture = page.getByTestId("generic-cutout-outline-fixture");
    const dialog = fixture.locator("[data-cutout-studio]");
    await expect(dialog.locator("canvas")).toBeVisible({ timeout: 30000 });

    await enableOutline(dialog);
    await dialog.locator('input[type="color"][aria-label="Outline color"]').evaluate((el: HTMLInputElement) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
      setter.call(el, "#0000ff");
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await setRange(dialog.locator('label:has-text("Thickness") input[type="range"]'), 16);
    await page.waitForTimeout(300);

    await dialog.getByRole("button", { name: "Save cutout" }).click();
    const result = fixture.getByTestId("generic-cutout-outline-result");
    await expect(result).toBeVisible({ timeout: 10000 });

    const hasBlueRing = await result.evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(img, 0, 0);
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] > 200 && data[i + 2] > 200 && data[i] < 80 && data[i + 1] < 80) return true;
      }
      return false;
    });
    expect(hasBlueRing, "expected at least one strongly-blue, mostly-opaque pixel somewhere in the saved PNG — the baked outline ring").toBe(true);
  });
});
