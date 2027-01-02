/**
 * Real-browser proof that a published SpaceSection visitor can switch to
 * Orbit and rotate around the current chapter target (ledger D34).
 */
import { test, expect } from "playwright/test";

type Pose = { position: number[]; target: number[] };

async function readPose(page: import("playwright/test").Page): Promise<Pose> {
  const text = await page.getByTestId("space-section-pose").innerText();
  return JSON.parse(text) as Pose;
}

function distance(a: number[], b: number[]) {
  return Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
}

test.describe("SpaceSection visitor orbit — real browser (ledger D34)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/qa/space-orbit");
    await expect(page.locator('[data-testid="space-stage"][data-ready="true"]')).toBeVisible({ timeout: 30_000 });
  });

  test("Orbit then Orbit right rotates around the chapter target", async ({ page }) => {
    await page.getByRole("button", { name: "Orbit" }).click();
    await expect(page.getByTestId("space-orbit-right")).toBeVisible();
    const before = await readPose(page);
    const beforeDistance = distance(before.position, before.target);
    await page.getByTestId("space-orbit-right").dispatchEvent("pointerdown");
    await expect.poll(async () => distance((await readPose(page)).position, before.position), { timeout: 8_000 }).toBeGreaterThan(0.1);
    await page.getByTestId("space-orbit-right").dispatchEvent("pointerup");
    const after = await readPose(page);
    expect(after.target).toEqual(before.target);
    expect(Math.abs(distance(after.position, after.target) - beforeDistance)).toBeLessThan(0.3);
  });

  test("Closer moves the camera toward the chapter target", async ({ page }) => {
    await page.getByRole("button", { name: "Orbit" }).click();
    const before = await readPose(page);
    const beforeDistance = distance(before.position, before.target);
    await page.getByTestId("space-orbit-in").dispatchEvent("pointerdown");
    await expect.poll(async () => distance((await readPose(page)).position, before.target), { timeout: 8_000 }).toBeLessThan(beforeDistance - 0.1);
    await page.getByTestId("space-orbit-in").dispatchEvent("pointerup");
  });

  test("Chapters returns the visitor to authored stops", async ({ page }) => {
    await page.getByRole("button", { name: "Orbit" }).click();
    await page.getByRole("button", { name: "Chapters" }).click();
    await expect(page.getByTestId("space-orbit-right")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Next →" })).toBeVisible();
  });
});
