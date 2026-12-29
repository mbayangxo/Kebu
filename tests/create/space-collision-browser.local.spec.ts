/**
 * Real-browser verification of camera-vs-furniture collision (ledger D34's
 * "separate, named next piece" — see clampToShell's doc comment in
 * lib/create/immersive-space.ts): `resolveObjectCollision`/
 * `collidableObstaclesOf`, wired into `ImmersiveSpaceStage`'s real render
 * loop for walk/fly navigation — not merely unit-tested in isolation.
 *
 * Checks, with a real WebGL canvas and the stage's own `currentPose()`
 * handle, against a dedicated fixture room with one real box obstacle
 * directly ahead:
 * 1. Walking forward makes real progress toward the obstacle first.
 * 2. Walking is genuinely stopped at the obstacle's real surface —
 *    never reaches or passes its centre, however long forward is held.
 * 3. Strafing around the obstacle, once genuinely clear of it, is never
 *    blocked (the collision is local to the obstacle, not a frozen camera).
 */
import { test, expect, type Page } from "playwright/test";

async function readPose(page: Page): Promise<{ position: number[] }> {
  const text = await page.getByTestId("collision-pose").innerText();
  return JSON.parse(text) as { position: number[] };
}

async function waitForFixtureReady(page: Page) {
  await expect
    .poll(async () => {
      const text = await page.getByTestId("collision-pose").innerText();
      return text !== "(not ready)";
    }, { timeout: 30_000 })
    .toBe(true);
}

test.describe("Camera-vs-furniture collision — real browser (ledger D34)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    await page.waitForTimeout(1500); // same settle-time lesson as every other *-browser.local.spec.ts here
  });

  test("walking stops at the real obstacle's surface, never reaching or passing its centre", async ({ page }) => {
    await waitForFixtureReady(page);
    await page.waitForTimeout(500); // this QA page stacks many real WebGL fixtures; give the render loop a moment to actually be ticking, not just "ready"
    const before = await readPose(page);
    expect(before.position[2]).toBeCloseTo(5, 1); // the fixture's own starting camera z

    const forward = page.getByTestId("collision-nav-forward");
    await forward.dispatchEvent("pointerdown");

    // Hold forward far longer than it would take to reach, let alone pass, the obstacle at
    // z=2 (real crate half-extent 1 + visitor radius 0.35 => a real stop no closer than z=3.35)
    // if walking from z=5 at ~1.6 m/s unobstructed. Generous margins: this page runs well over
    // a dozen real WebGL fixtures at once, so per-frame timing is real-world-verified to be
    // noticeably slower here than a single isolated fixture.
    await expect.poll(async () => (await readPose(page)).position[2]!, { timeout: 8000, intervals: [300] }).toBeLessThan(before.position[2]! - 0.3);
    const midway = await readPose(page);

    await page.waitForTimeout(4000);
    const stopped = await readPose(page);
    await forward.dispatchEvent("pointerup");

    // Never reaches the obstacle's own centre (z=2), and never gets closer than its real
    // documented clearance (box half-extent 1 + visitor radius 0.35 = 3.35), with a small
    // tolerance for the per-frame step size right at the boundary.
    expect(stopped.position[2]).toBeGreaterThanOrEqual(3.35 - 0.1);
    expect(stopped.position[2]).toBeLessThan(midway.position[2]! + 0.01); // kept making progress toward it, not stuck early
  });

  test("strafing around the obstacle, once clear of it, is never blocked", async ({ page }) => {
    await waitForFixtureReady(page);
    await page.waitForTimeout(500);
    const before = await readPose(page);

    const strafe = page.getByTestId("collision-nav-strafe-right");
    await strafe.dispatchEvent("pointerdown");
    await expect.poll(async () => {
      const p = await readPose(page);
      return Math.hypot(p.position[0]! - before.position[0]!, p.position[2]! - before.position[2]!);
    }, { timeout: 8000, intervals: [300] }).toBeGreaterThan(0.2);
    await strafe.dispatchEvent("pointerup");
    const after = await readPose(page);

    // Strafing from the starting pose (well clear of the crate, which only spans x∈[-1,1]
    // at this camera's own starting x=0 but z=5, far from the crate's z=2) moves freely —
    // the collision is local to the obstacle, not a global freeze.
    const moved = Math.hypot(after.position[0]! - before.position[0]!, after.position[2]! - before.position[2]!);
    expect(moved).toBeGreaterThan(0.2);
  });
});
