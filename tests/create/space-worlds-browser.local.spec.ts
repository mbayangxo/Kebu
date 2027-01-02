/**
 * Real-browser proof that a published SpaceSection can enter a saved
 * connected space, return home, and jump into an adjoining room (ledger D34).
 */
import { test, expect } from "playwright/test";

async function readPose(page: import("playwright/test").Page): Promise<{ z: number }> {
  const text = await page.getByTestId("space-section-pose").innerText();
  const parsed = JSON.parse(text) as { position: number[] };
  return { z: parsed.position[2]! };
}

test.describe("SpaceSection connected spaces — real browser (ledger D34)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/qa/space-worlds");
    await expect(page.locator('[data-testid="space-stage"][data-ready="true"]')).toBeVisible({ timeout: 30_000 });
  });

  test("Enter gallery swaps the saved world, then Return restores the dining room", async ({ page }) => {
    await expect(page.locator("[data-active-world]")).toHaveAttribute("data-active-world", "home");
    await page.getByTestId("space-enter-gallery").click();
    await expect(page.locator("[data-active-world]")).toHaveAttribute("data-active-world", "gallery");
    await expect(page.locator('[data-testid="space-stage"][data-ready="true"]')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId("space-enter-home").click();
    await expect(page.locator("[data-active-world]")).toHaveAttribute("data-active-world", "home");
  });

  test("the Kitchen chapter stands the visitor in the adjoining room", async ({ page }) => {
    await page.getByRole("button", { name: "Kitchen" }).click();
    await expect.poll(async () => (await readPose(page)).z, { timeout: 8_000 }).toBeLessThan(-6.4);
  });
});
