/**
 * Real-browser proof for ledger D34 outdoor and building shells.
 * Outdoor walk crosses open ground and stops at the plot edge.
 * A building visitor walks out the front door onto the courtyard and returns.
 */
import { test, expect, type Page } from "playwright/test";

async function readPose(page: Page): Promise<{ x: number; y: number; z: number }> {
  const text = await page.getByTestId("grounds-pose").innerText();
  const parsed = JSON.parse(text) as { position: number[] };
  return { x: parsed.position[0]!, y: parsed.position[1]!, z: parsed.position[2]! };
}

test.describe("Space outdoor and building — real browser (ledger D34)", () => {
  test("outdoor walk crosses the open plot and stops at the edge", async ({ page }) => {
    await page.goto("/qa/space-grounds");
    await expect(page.locator('[data-testid="grounds-stage"] [data-testid="space-stage"][data-ready="true"][data-shell="outdoor"]')).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => page.getByTestId("grounds-pose").innerText(), { timeout: 15_000 }).not.toBe("(not ready)");
    const start = await readPose(page);
    await page.getByTestId("nav-forward").dispatchEvent("pointerdown");
    await expect.poll(async () => (await readPose(page)).z, { timeout: 16_000 }).toBeLessThan(-8);
    const edge = await readPose(page);
    await page.getByTestId("nav-forward").dispatchEvent("pointerup");
    expect(start.z).toBeGreaterThan(4);
    expect(edge.z).toBeGreaterThanOrEqual(-(24 / 2 - 0.3) - 0.05);
    expect(edge.z).toBeLessThan(-8);
  });

  test("building walk leaves through the front door and comes back inside", async ({ page }) => {
    await page.goto("/qa/space-grounds");
    await page.getByTestId("place-building").click();
    await expect(page.locator('[data-testid="grounds-stage"] [data-testid="space-stage"][data-ready="true"][data-shell="building"]')).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => page.getByTestId("grounds-pose").innerText(), { timeout: 15_000 }).not.toBe("(not ready)");
    await page.getByTestId("nav-forward").dispatchEvent("pointerdown");
    await expect.poll(async () => (await readPose(page)).z, { timeout: 12_000 }).toBeLessThan(-5.4);
    await page.getByTestId("nav-forward").dispatchEvent("pointerup");
    await page.getByTestId("nav-back").dispatchEvent("pointerdown");
    await expect.poll(async () => (await readPose(page)).z, { timeout: 12_000 }).toBeGreaterThan(-4);
    await page.getByTestId("nav-back").dispatchEvent("pointerup");
  });

  test("building walk beside the front door stays inside", async ({ page }) => {
    await page.goto("/qa/space-grounds");
    await page.getByTestId("place-building").click();
    await expect(page.locator('[data-testid="grounds-stage"] [data-testid="space-stage"][data-ready="true"][data-shell="building"]')).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => page.getByTestId("grounds-pose").innerText(), { timeout: 15_000 }).not.toBe("(not ready)");
    await page.getByTestId("nav-right").dispatchEvent("pointerdown");
    await expect.poll(async () => Math.abs((await readPose(page)).x), { timeout: 8_000 }).toBeGreaterThan(1.2);
    await page.getByTestId("nav-right").dispatchEvent("pointerup");
    await page.getByTestId("nav-forward").dispatchEvent("pointerdown");
    await page.waitForTimeout(2500);
    const side = await readPose(page);
    await page.getByTestId("nav-forward").dispatchEvent("pointerup");
    expect(Math.abs(side.x)).toBeGreaterThan(1.2);
    expect(side.z).toBeGreaterThan(-(10 / 2 - 0.3) - 0.05);
  });

  test("published courtyard Walk moves the visitor, and Text view keeps the chapter", async ({ page }) => {
    await page.goto("/qa/space-grounds");
    await expect(page.locator('.kebu-space-section [data-testid="space-stage"][data-ready="true"][data-shell="outdoor"]')).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Walk", exact: true }).click();
    await expect(page.getByTestId("space-walk-forward")).toBeVisible();
    const startText = await page.getByTestId("space-section-pose").innerText();
    const start = JSON.parse(startText) as { position: number[] };
    await page.getByTestId("space-walk-forward").dispatchEvent("pointerdown");
    await expect.poll(async () => {
      const pose = JSON.parse(await page.getByTestId("space-section-pose").innerText()) as { position: number[] };
      return pose.position[2]!;
    }, { timeout: 12_000 }).toBeLessThan(start.position[2]! - 1);
    await page.getByTestId("space-walk-forward").dispatchEvent("pointerup");
    await page.getByRole("button", { name: "Text view" }).click();
    await expect(page.getByText("Walk the open ground. There are no walls.")).toBeVisible();
  });
});
