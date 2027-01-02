/**
 * Real-browser proof that a published SpaceSection visitor can switch to
 * Walk and pass through an adjoining-room doorway (ledger D34).
 */
import { test, expect } from "playwright/test";

async function readPose(page: import("playwright/test").Page): Promise<{ y: number; z: number }> {
  const text = await page.getByTestId("space-section-pose").innerText();
  const parsed = JSON.parse(text) as { position: number[] };
  return { y: parsed.position[1]!, z: parsed.position[2]! };
}

test.describe("SpaceSection visitor walk — real browser (ledger D34)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/qa/space-walk");
    await expect(page.locator('[data-testid="space-stage"][data-ready="true"]')).toBeVisible({ timeout: 30_000 });
  });

  test("Walk then Forward carries the visitor through the doorway", async ({ page }) => {
    await page.getByRole("button", { name: "Walk" }).click();
    await expect(page.getByTestId("space-walk-forward")).toBeVisible();
    const start = await readPose(page);
    expect(start.z).toBeGreaterThan(-5);
    await page.getByTestId("space-walk-forward").dispatchEvent("pointerdown");
    await expect.poll(async () => (await readPose(page)).z, { timeout: 12_000 }).toBeLessThan(-6.4);
    await page.getByTestId("space-walk-forward").dispatchEvent("pointerup");
  });

  test("Fly then Rise lifts the visitor without leaving chapter controls behind", async ({ page }) => {
    await page.getByRole("button", { name: "Fly" }).click();
    await expect(page.getByTestId("space-fly-rise")).toBeVisible();
    const start = await readPose(page);
    await page.getByTestId("space-fly-rise").dispatchEvent("pointerdown");
    await expect.poll(async () => (await readPose(page)).y, { timeout: 8_000 }).toBeGreaterThan(start.y + 0.15);
    await page.getByTestId("space-fly-rise").dispatchEvent("pointerup");
  });

  test("Chapters returns the visitor to authored stops", async ({ page }) => {
    await page.getByRole("button", { name: "Walk" }).click();
    await page.getByRole("button", { name: "Chapters" }).click();
    await expect(page.getByTestId("space-walk-forward")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Next →" })).toBeVisible();
  });
});
