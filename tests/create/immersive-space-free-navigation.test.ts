import { describe, expect, it } from "vitest";
import {
  advanceFlyCamera,
  advanceOrbitCamera,
  advanceWalkCamera,
  clampToShell,
  type CameraPose,
} from "@/lib/create/immersive-space";

/**
 * Real tests for the free walk/fly/orbit camera navigation (ledger D34,
 * queue #14 §5.1) — the single most load-bearing confirmed-missing piece
 * found auditing the shared immersive-space engine (today's only
 * navigation is jumping between fixed, authored camera chapters). These
 * are the pure, foundational math functions; wiring them into
 * ImmersiveSpaceStage's live render loop is an honestly-named next
 * sub-slice, not attempted in this batch.
 */
const shell = { length: 10, width: 2.5, height: 2 };
// A wide-open shell for tests about pure direction/magnitude, so the room's
// own real walls (the aircraft cabin is only 2.5m wide) never interfere with
// what's being checked — the clamp itself gets its own dedicated tests above.
const openShell = { length: 1000, width: 1000, height: 1000 };
const zero = { forward: 0, strafe: 0, rise: 0 };

function facingPose(target: [number, number, number] = [0, 1, 1]): CameraPose {
  return { position: [0, 1, 0], target, fov: 55 };
}

describe("clampToShell — the real, simple room bound (not per-object collision, a separate named next piece)", () => {
  it("is a no-op for a position already well inside the room", () => {
    expect(clampToShell([0, 1, 0], shell)).toEqual([0, 1, 0]);
  });

  it("clamps x/z to the room's own real footprint, minus the margin, never letting a position clip through a wall", () => {
    const [x, , z] = clampToShell([10, 1, 10], shell, 0.3);
    expect(x).toBeCloseTo(shell.width / 2 - 0.3);
    expect(z).toBeCloseTo(shell.length / 2 - 0.3);
    const [x2, , z2] = clampToShell([-10, 1, -10], shell, 0.3);
    expect(x2).toBeCloseTo(-(shell.width / 2 - 0.3));
    expect(z2).toBeCloseTo(-(shell.length / 2 - 0.3));
  });

  it("clamps y between the margin and the room's own real height minus the margin", () => {
    expect(clampToShell([0, 10, 0], shell, 0.3)[1]).toBeCloseTo(shell.height - 0.3);
    expect(clampToShell([0, -10, 0], shell, 0.3)[1]).toBeCloseTo(0.3);
  });
});

describe("advanceWalkCamera — flat movement, ignoring pitch, clamped to the room", () => {
  it("is a no-op with no input", () => {
    const pose = facingPose();
    expect(advanceWalkCamera(pose, zero, 1, shell)).toEqual(pose);
  });

  it("moves forward along the flat direction the camera is looking, carrying the target by the same delta (the look direction doesn't change)", () => {
    const pose = facingPose([0, 1, 1]); // looking straight along +z
    const next = advanceWalkCamera(pose, { ...zero, forward: 1 }, 1, shell, 1.6);
    expect(next.position[2]).toBeCloseTo(1.6);
    expect(next.position[0]).toBeCloseTo(0);
    expect(next.position[1]).toBe(pose.position[1]); // walking never changes eye height
    expect(next.target[2] - next.position[2]).toBeCloseTo(pose.target[2] - pose.position[2]); // same look direction preserved
  });

  it("strafes perpendicular to the forward direction", () => {
    const pose = facingPose([0, 1, 1]); // forward is +z, so strafe moves along x
    const next = advanceWalkCamera(pose, { ...zero, strafe: 1 }, 1, openShell, 1.6);
    expect(Math.abs(next.position[0])).toBeCloseTo(1.6);
    expect(next.position[2]).toBeCloseTo(0);
  });

  it("caps combined forward+strafe at the same top speed as either alone — a diagonal hold is not faster", () => {
    const pose = facingPose([0, 1, 1]);
    const straight = advanceWalkCamera(pose, { ...zero, forward: 1 }, 1, openShell, 1.6);
    const diagonal = advanceWalkCamera(pose, { forward: 1, strafe: 1, rise: 0 }, 1, openShell, 1.6);
    const straightDist = Math.hypot(straight.position[0] - pose.position[0], straight.position[2] - pose.position[2]);
    const diagonalDist = Math.hypot(diagonal.position[0] - pose.position[0], diagonal.position[2] - pose.position[2]);
    expect(diagonalDist).toBeCloseTo(straightDist, 4);
  });

  it("ignores pitch (looking up/down) entirely — walking stays level even when the target is far above or below", () => {
    const lookingDown = facingPose([0, -5, 1]), lookingUp = facingPose([0, 5, 1]);
    const a = advanceWalkCamera(lookingDown, { ...zero, forward: 1 }, 1, shell, 1.6);
    const b = advanceWalkCamera(lookingUp, { ...zero, forward: 1 }, 1, shell, 1.6);
    expect(a.position[1]).toBe(lookingDown.position[1]);
    expect(b.position[1]).toBe(lookingUp.position[1]);
  });

  it("never walks the visitor through a wall, clamped to the room's own real shell", () => {
    const pose = facingPose([0, 1, 1]);
    // Walking forward for far longer than the room is long.
    let current = pose;
    for (let i = 0; i < 50; i++) current = advanceWalkCamera(current, { ...zero, forward: 1 }, 1, shell, 1.6);
    expect(current.position[2]).toBeLessThanOrEqual(shell.length / 2);
  });
});

describe("advanceFlyCamera — full 3D movement along the real view direction, plus independent rise", () => {
  it("is a no-op with no input", () => {
    const pose = facingPose();
    expect(advanceFlyCamera(pose, zero, 1, shell)).toEqual(pose);
  });

  it("moving forward while looking up actually climbs, unlike walking", () => {
    const lookingUp = facingPose([0, 5, 1]);
    const next = advanceFlyCamera(lookingUp, { ...zero, forward: 1 }, 1, shell, 2.2);
    expect(next.position[1]).toBeGreaterThan(lookingUp.position[1]);
  });

  it("rise moves straight up/down independent of where the camera is looking", () => {
    const pose = facingPose([0, 1, 1]); // looking level
    const next = advanceFlyCamera(pose, { ...zero, rise: 1 }, 1, shell, 2.2);
    expect(next.position[1]).toBeGreaterThan(pose.position[1]);
    expect(next.position[0]).toBeCloseTo(pose.position[0]);
    expect(next.position[2]).toBeCloseTo(pose.position[2]);
  });

  it("is clamped to the room's own real height, never flying through the ceiling or floor", () => {
    const pose = facingPose([0, 1, 1]);
    let current = pose;
    for (let i = 0; i < 50; i++) current = advanceFlyCamera(current, { ...zero, rise: 1 }, 1, shell, 2.2);
    expect(current.position[1]).toBeLessThanOrEqual(shell.height);
    current = pose;
    for (let i = 0; i < 50; i++) current = advanceFlyCamera(current, { ...zero, rise: -1 }, 1, shell, 2.2);
    expect(current.position[1]).toBeGreaterThanOrEqual(0);
  });
});

describe("advanceOrbitCamera — rotates around a fixed pivot, reusing lookAround's own spherical-coordinate math", () => {
  const pivot: [number, number, number] = [0, 1, 0];

  it("is a no-op with no input", () => {
    const pose: CameraPose = { position: [0, 1, 4], target: pivot, fov: 55 };
    const next = advanceOrbitCamera(pose, pivot, { yawDelta: 0, pitchDelta: 0, zoom: 0 }, 1);
    next.position.forEach((v, i) => expect(v).toBeCloseTo(pose.position[i]!));
  });

  it("the target always stays exactly the pivot, whatever the camera does", () => {
    const pose: CameraPose = { position: [0, 1, 4], target: pivot, fov: 55 };
    const next = advanceOrbitCamera(pose, pivot, { yawDelta: 0.5, pitchDelta: 0.1, zoom: 0.5 }, 1);
    expect(next.target).toEqual(pivot);
  });

  it("preserves distance from the pivot when only orbiting (no zoom)", () => {
    const pose: CameraPose = { position: [0, 1, 4], target: pivot, fov: 55 };
    const distBefore = Math.hypot(pose.position[0] - pivot[0], pose.position[1] - pivot[1], pose.position[2] - pivot[2]);
    const next = advanceOrbitCamera(pose, pivot, { yawDelta: 0.8, pitchDelta: 0, zoom: 0 }, 1);
    const distAfter = Math.hypot(next.position[0] - pivot[0], next.position[1] - pivot[1], next.position[2] - pivot[2]);
    expect(distAfter).toBeCloseTo(distBefore, 4);
  });

  it("zoom moves the camera closer to or further from the pivot, clamped within real bounds", () => {
    const pose: CameraPose = { position: [0, 1, 4], target: pivot, fov: 55 };
    const closer = advanceOrbitCamera(pose, pivot, { yawDelta: 0, pitchDelta: 0, zoom: 1 }, 1, { min: 1, max: 12 }, 1.2);
    const closerDist = Math.hypot(closer.position[0] - pivot[0], closer.position[1] - pivot[1], closer.position[2] - pivot[2]);
    expect(closerDist).toBeLessThan(3);
    let current = pose;
    for (let i = 0; i < 20; i++) current = advanceOrbitCamera(current, pivot, { yawDelta: 0, pitchDelta: 0, zoom: 1 }, 1, { min: 1, max: 12 }, 1.2);
    const clampedDist = Math.hypot(current.position[0] - pivot[0], current.position[1] - pivot[1], current.position[2] - pivot[2]);
    expect(clampedDist).toBeGreaterThanOrEqual(1);
  });
});
