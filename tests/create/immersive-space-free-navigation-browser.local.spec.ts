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

    // restaurantRoom()'s own procedural layout puts stop 0's "Table 2"
    // (tableRows=2/tableCols=3, so table-2-2 at (0,0,4.5)) directly ahead
    // of this stop's camera at (0,1.6,5.4) — moving straight forward is -z,
    // same direction as table-2-2. Now that built-in furniture gets a real
    // default collision footprint (ledger D34's furniture-footprint work,
    // DEFAULT_FIXTURE_FOOTPRINT.table: a 0.5m-radius cylinder), that table
    // is a genuine, non-exempt obstacle 0.9m from the camera's spawn
    // (|5.4-4.5|) — just 0.05m beyond the combined table+visitor radius
    // (0.5+0.35=0.85) that `resolveObjectCollision` stops at. This is real,
    // intentional collision (the camera never overlapped the table, so it
    // was never spawn-exempted), not the "spawn inside an obstacle" case
    // the exemption mechanism exists for — the chair at this same stop
    // (table-2-2-chair-1, (0,0,5.12)) IS spawn-exempted instead, which is
    // exactly why forward progress is a real, small, non-zero amount
    // rather than the full zero the original regression showed before the
    // exemption mechanism existed. Asserting the real, tight boundary here
    // (rather than the pre-furniture-collision "free ~0.96m" expectation)
    // proves push-back genuinely engages against a real preset's own real
    // geometry, not just this file's own synthetic fixtures.
    const forward = page.getByTestId("nav-forward");
    await forward.dispatchEvent("pointerdown");
    await page.waitForTimeout(600);
    await forward.dispatchEvent("pointerup");
    const afterForward = await readPose(page);
    const forwardDistance = Math.hypot(afterForward.position[0]! - before.position[0]!, afterForward.position[2]! - before.position[2]!);
    expect(forwardDistance).toBeGreaterThan(0.01); // real progress, not the old zero-movement regression
    expect(forwardDistance).toBeLessThan(0.15); // but genuinely stopped well short of the pre-collision ~0.96m by the real table boundary

    // Strafing sideways from here has real room (no obstacle sits beside
    // this stop in x) — proving ordinary collision-aware movement keeps
    // working normally once the camera is no longer right at its spawn
    // point/exemption set, the other half of the coordinator's required
    // proof (the dedicated space-collision-fixture.tsx gate proves the
    // same property with exact, hand-derived clearance numbers).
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
