/**
 * Real-browser proof for ledger D34 multi-room composition: a visitor in
 * walk mode can pass through the front doorway into the adjoining kitchen.
 */
import { test, expect } from "playwright/test";

async function readPose(page: import("playwright/test").Page): Promise<{ x: number; z: number }> {
  const text = await page.getByTestId("rooms-pose").innerText();
  const parsed = JSON.parse(text) as { position: number[] };
  return { x: parsed.position[0]!, z: parsed.position[2]! };
}

test.describe("Space adjoining rooms — real browser (ledger D34)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/qa/space-rooms");
    await expect(page.locator('[data-testid="space-stage"][data-ready="true"]')).toBeVisible({ timeout: 30_000 });
  });

  test("walking forward through the doorway enters the kitchen", async ({ page }) => {
    await page.getByTestId("mode-walk").click();
    const start = await readPose(page);
    expect(start.z).toBeGreaterThan(-5);
    await page.getByTestId("nav-forward").dispatchEvent("pointerdown");
    await expect.poll(async () => (await readPose(page)).z, { timeout: 12_000 }).toBeLessThan(-6.4);
    await page.getByTestId("nav-forward").dispatchEvent("pointerup");
  });

  test("walking back from the kitchen returns to the main room", async ({ page }) => {
    await page.getByTestId("mode-walk").click();
    await page.getByTestId("nav-forward").dispatchEvent("pointerdown");
    await expect.poll(async () => (await readPose(page)).z, { timeout: 12_000 }).toBeLessThan(-6.4);
    await page.getByTestId("nav-forward").dispatchEvent("pointerup");
    await page.getByTestId("nav-back").dispatchEvent("pointerdown");
    await expect.poll(async () => (await readPose(page)).z, { timeout: 12_000 }).toBeGreaterThan(-5);
    await page.getByTestId("nav-back").dispatchEvent("pointerup");
  });

  test("walking into the front wall beside the doorway stays in the main room", async ({ page }) => {
    await page.getByTestId("mode-walk").click();
    await page.getByTestId("nav-right").dispatchEvent("pointerdown");
    await expect.poll(async () => Math.abs((await readPose(page)).x), { timeout: 8_000 }).toBeGreaterThan(1.6);
    await page.getByTestId("nav-right").dispatchEvent("pointerup");
    await page.getByTestId("nav-forward").dispatchEvent("pointerdown");
    await page.waitForTimeout(5000);
    await page.getByTestId("nav-forward").dispatchEvent("pointerup");
    const end = await readPose(page);
    expect(end.z).toBeGreaterThanOrEqual(-5.75);
  });
});
