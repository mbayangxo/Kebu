/**
 * Real-browser proof that an imported model blocks walk navigation
 * (ledger D34). The fixture loads `/demo/3d/textured-box.glb` on the
 * forward path. After the stage is ready, holding Forward must stop the
 * visitor short of the model's centre instead of passing through it.
 */
import { test, expect, type Page } from "playwright/test";

async function readPose(page: Page): Promise<{ position: number[] }> {
  const text = await page.getByTestId("model-collision-pose").innerText();
  return JSON.parse(text) as { position: number[] };
}

test("walking stops at an imported model and never reaches its centre", async ({ page }) => {
  await page.goto("/qa/space-model-collision");
  await expect
    .poll(async () => page.getByTestId("model-collision-pose").innerText(), { timeout: 30_000 })
    .not.toBe("(not ready)");
  await page.waitForTimeout(800);
  const before = await readPose(page);
  expect(before.position[2]).toBeCloseTo(4.2, 1);

  const forward = page.getByTestId("model-collision-forward");
  await forward.dispatchEvent("pointerdown");
  await expect.poll(async () => (await readPose(page)).position[2]!, { timeout: 8000, intervals: [250] }).toBeLessThan(before.position[2]! - 0.3);
  await page.waitForTimeout(2500);
  const stopped = await readPose(page);
  await forward.dispatchEvent("pointerup");

  // Model centre is z=1.5. Passing through it would put the camera at or
  // beyond that centre. A real stop stays on the near side.
  expect(stopped.position[2]).toBeGreaterThan(1.5);
  expect(stopped.position[2]).toBeLessThan(before.position[2]! - 0.3);
});
