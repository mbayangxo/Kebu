/**
 * Real-browser proof that the reusable grid / spacing / type-scale system
 * actually changes layout on a SiteRenderer-backed QA fixture:
 *   1. default 12-column grid and modular type roles render,
 *   2. switching to 8 columns and a loose gutter changes computed grid tracks and gap,
 *   3. a dramatic type ratio increases the live h1 size.
 *
 * Run via scripts/verify-layout-scale-local-ui.mjs.
 */
import { test, expect } from "playwright/test";

test.describe("Reusable site layout scale, real browser", () => {
  test("renders a 12-column grid and a modular type scale by default", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/qa/layout-scale");
    const grid = page.getByTestId("layout-scale-grid");
    await expect(grid).toBeVisible();
    const tracks = await grid.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").filter(Boolean).length);
    expect(tracks).toBe(12);
    const h1 = page.locator("[data-testid='layout-scale-grid-host'] h1");
    const caption = page.locator("[data-testid='layout-scale-grid-host'] .kebu-type-caption");
    const h1Size = await h1.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    const captionSize = await caption.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(h1Size).toBeGreaterThan(captionSize);
  });

  test("changing columns and gutter updates the live grid", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/qa/layout-scale");
    const grid = page.getByTestId("layout-scale-grid");
    await page.getByRole("button", { name: "8 columns" }).click();
    await expect
      .poll(async () => grid.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").filter(Boolean).length))
      .toBe(8);
    const beforeGap = await grid.evaluate((el) => parseFloat(getComputedStyle(el).gap));
    await page.getByRole("button", { name: "loose gutter" }).click();
    await expect
      .poll(async () => grid.evaluate((el) => parseFloat(getComputedStyle(el).gap)))
      .toBeGreaterThan(beforeGap);
  });

  test("a dramatic type ratio increases the live heading size", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/qa/layout-scale");
    const h1 = page.locator("[data-testid='layout-scale-grid-host'] h1");
    const before = await h1.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    await page.getByRole("button", { name: "dramatic type" }).click();
    await expect
      .poll(async () => h1.evaluate((el) => parseFloat(getComputedStyle(el).fontSize)))
      .toBeGreaterThan(before);
  });

  test("generic Features cards sit on the reusable site grid", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/qa/layout-scale");
    const featuresGrid = page.locator(".kebu-site .kebu-layout-grid").filter({ hasText: "First card" });
    await expect(featuresGrid).toBeVisible();
    const tracks = await featuresGrid.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").filter(Boolean).length);
    expect(tracks).toBe(12);
    const firstCard = featuresGrid.locator(".kebu-span-4").first();
    await expect(firstCard).toBeVisible();
  });

  test("generic Products and Gallery sit on the reusable site grid", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/qa/layout-scale");
    const productsGrid = page.locator(".kebu-site .kebu-layout-grid").filter({ hasText: "Canvas tote" });
    await expect(productsGrid).toBeVisible();
    expect(await productsGrid.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").filter(Boolean).length)).toBe(12);
    await expect(productsGrid.locator(".kebu-span-4").first()).toBeVisible();
    const galleryGrid = page.locator(".kebu-site .kebu-layout-grid").filter({ has: page.getByAltText("Gallery one") });
    await expect(galleryGrid).toBeVisible();
    expect(await galleryGrid.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").filter(Boolean).length)).toBe(12);
    await expect(galleryGrid.locator(".kebu-span-4").first()).toBeVisible();
  });

  test("the grid collapses to 4 columns on a phone-width viewport", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/qa/layout-scale");
    const grid = page.getByTestId("layout-scale-grid");
    await expect(grid).toBeVisible();
    const tracks = await grid.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").filter(Boolean).length);
    expect(tracks).toBe(4);
  });
});
