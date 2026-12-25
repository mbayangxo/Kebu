/**
 * Real-browser verification of ledger D34's free walk/fly/orbit navigation
 * wiring: ImmersiveSpaceStage's new opt-in `navigationMode`/`navInput`/
 * `orbitInput` props, driving the pure advanceWalkCamera/advanceFlyCamera/
 * advanceOrbitCamera math (lib/create/immersive-space.ts) from inside the
 * real three.js render loop — not merely unit-tested in isolation.
 *
 * Checks, with a real WebGL canvas and the stage's own `currentPose()`
 * handle (the same one "use this view" authoring already relies on):
 * 1. The default "chapters" mode is untouched — the camera does not drift
 *    on its own.
 * 2. "walk" mode actually moves the camera forward over real time, and
 *    strafing moves it sideways.
 * 3. "fly" mode's rise actually changes camera height independent of
 *    forward/strafe.
 * 4. "orbit" mode actually rotates the camera around a fixed point rather
 *    than translating it.
 */
import { test, expect, type Page } from "playwright/test";

async function readPose(page: Page): Promise<{ position: number[]; target: number[] }> {
  const text = await page.getByTestId("free-nav-pose").innerText();
  return JSON.parse(text) as { position: number[]; target: number[] };
}

async function waitForFixtureReady(page: Page) {
  await expect
    .poll(async () => {
      const text = await page.getByTestId("free-nav-pose").innerText();
      return text !== "(not ready)";
    }, { timeout: 30_000 })
    .toBe(true);
}

test.describe("Free walk/fly/orbit navigation — real browser (ledger D34)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    await page.waitForTimeout(1500); // same settle-time lesson as every other *-browser.local.spec.ts here
  });

  test("default chapters mode: the camera does not drift on its own", async ({ page }) => {
    await waitForFixtureReady(page);
    const before = await readPose(page);
    await page.waitForTimeout(800);
    const after = await readPose(page);
    expect(after.position).toEqual(before.position);
    expect(after.target).toEqual(before.target);
  });

  test("walk mode: holding forward actually moves the camera over real time, and strafing moves it sideways", async ({ page }) => {
    await waitForFixtureReady(page);
    await page.getByTestId("mode-walk").click();
    const before = await readPose(page);

    const forward = page.getByTestId("nav-forward");
    await forward.dispatchEvent("pointerdown");
    await page.waitForTimeout(600);
    await forward.dispatchEvent("pointerup");
    const afterForward = await readPose(page);
    const forwardDistance = Math.hypot(afterForward.position[0]! - before.position[0]!, afterForward.position[2]! - before.position[2]!);
    expect(forwardDistance).toBeGreaterThan(0.2); // ~1.6 m/s * 0.6s, well above noise

    const strafe = page.getByTestId("nav-right");
    await strafe.dispatchEvent("pointerdown");
    await page.waitForTimeout(600);
    await strafe.dispatchEvent("pointerup");
    const afterStrafe = await readPose(page);
    const strafeDistance = Math.hypot(afterStrafe.position[0]! - afterForward.position[0]!, afterStrafe.position[2]! - afterForward.position[2]!);
    expect(strafeDistance).toBeGreaterThan(0.2);

    // Walking never changes eye height.
    expect(afterStrafe.position[1]).toBeCloseTo(before.position[1]!, 2);
  });

  test("fly mode: rise actually climbs, independent of forward/strafe", async ({ page }) => {
    await waitForFixtureReady(page);
    await page.getByTestId("mode-fly").click();
    const before = await readPose(page);

    const up = page.getByTestId("nav-up");
    await up.dispatchEvent("pointerdown");
    await page.waitForTimeout(500);
    await up.dispatchEvent("pointerup");
    const after = await readPose(page);
    expect(after.position[1]!).toBeGreaterThan(before.position[1]!);
  });

  test("orbit mode: rotates around a fixed point rather than translating the camera far away", async ({ page }) => {
    await waitForFixtureReady(page);
    await page.getByTestId("mode-orbit").click();
    const before = await readPose(page);
    // advanceOrbitCamera always sets target = pivot, so before.target IS the
    // real pivot — compute distance from it directly rather than assuming
    // the pivot is the world origin.
    const distanceFrom = (pos: number[], pivot: number[]) => Math.hypot(pos[0]! - pivot[0]!, pos[1]! - pivot[1]!, pos[2]! - pivot[2]!);
    const beforeDistance = distanceFrom(before.position, before.target);

    const orbitLeft = page.getByTestId("nav-orbit-left");
    await orbitLeft.dispatchEvent("pointerdown");
    await page.waitForTimeout(600);
    await orbitLeft.dispatchEvent("pointerup");
    const after = await readPose(page);

    // The pivot itself never moves...
    expect(after.target).toEqual(before.target);
    // ...the camera moved (it orbited)...
    const moved = distanceFrom(after.position, before.position);
    expect(moved).toBeGreaterThan(0.1);
    // ...but stayed roughly the same distance from that fixed pivot — a rotation, not a translation.
    const afterDistance = distanceFrom(after.position, after.target);
    expect(Math.abs(afterDistance - beforeDistance)).toBeLessThan(0.3);
  });
});
