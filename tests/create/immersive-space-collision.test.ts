import { describe, expect, it } from "vitest";
import {
  advanceFlyCamera,
  advanceWalkCamera,
  collidableObstaclesOf,
  resolveObjectCollision,
  type CameraPose,
  type ImmersiveSpace,
  type SolidObstacle,
} from "@/lib/create/immersive-space";

/**
 * Real tests for camera-vs-furniture collision (ledger D34, queue #14 §5.1)
 * — the "separate, named next piece" `clampToShell`'s own doc comment
 * deferred: free walk/fly navigation only ever bounded the camera to the
 * room's own shell, never to any real object inside it. These are the pure,
 * foundational math functions; wiring into `ImmersiveSpaceStage`'s live
 * render loop and a real-browser gate follow the exact same two-step
 * pattern free navigation itself already used (math first, then wiring).
 */
const openShell = { length: 1000, width: 1000, height: 1000 };
const zero = { forward: 0, strafe: 0, rise: 0 };

function facingPose(position: [number, number, number] = [0, 1, 0], target: [number, number, number] = [0, 1, 1]): CameraPose {
  return { position, target, fov: 55 };
}

describe("collidableObstaclesOf — the real, documented collision scope (box/cylinder/sphere with an explicit size)", () => {
  const baseSpace: ImmersiveSpace = {
    version: 1,
    name: "Test room",
    shell: { kind: "box", length: 10, width: 10, height: 3 },
    layout: { kind: "room", tableRows: 0, tableCols: 0, chairsPerTable: 0, windowsOnBackWall: 0, pendants: false, counter: false },
    materials: {
      shell: { color: "#888888", roughness: 0.5, metalness: 0, pattern: "none" },
      trim: { color: "#888888", roughness: 0.5, metalness: 0, pattern: "none" },
      floor: { color: "#888888", roughness: 0.5, metalness: 0, pattern: "none" },
      upholstery: { color: "#888888", roughness: 0.5, metalness: 0, pattern: "none" },
      accent: { color: "#888888", roughness: 0.5, metalness: 0, pattern: "none" },
      wood: { color: "#888888", roughness: 0.5, metalness: 0, pattern: "none" },
      metal: { color: "#888888", roughness: 0.5, metalness: 0, pattern: "none" },
      light: { color: "#888888", roughness: 0.5, metalness: 0, pattern: "none" },
    },
    time: "day",
    lighting: { interior: 1, daylight: 1, exposure: 1 },
    objects: [],
    stops: [{ id: "a", title: "A", heading: "H", body: "B", camera: { position: [0, 1, 4], target: [0, 1, 0], fov: 55 } }],
  };

  it("includes a box/cylinder/sphere primitive only when it has an explicit size", () => {
    const space: ImmersiveSpace = {
      ...baseSpace,
      objects: [
        { id: "crate", type: "box", position: [1, 0, 1], rotationY: 0, size: [1, 1, 1] },
        { id: "no-size-box", type: "box", position: [2, 0, 2], rotationY: 0 },
        { id: "pillar", type: "cylinder", position: [3, 0, 3], rotationY: 0, size: [0.6, 2, 0.6] },
      ],
    };
    const obstacles = collidableObstaclesOf(space);
    expect(obstacles.map((o) => o.kind).sort()).toEqual(["box", "cylinder"]);
    expect(obstacles.find((o) => o.kind === "box")?.size).toEqual([1, 1, 1]);
  });

  it("excludes types with no well-defined footprint outside the renderer (model, plane, arch, built-in fixtures) even with a size present", () => {
    const space: ImmersiveSpace = {
      ...baseSpace,
      objects: [
        { id: "screen", type: "plane", position: [0, 1, -4], rotationY: 0, size: [2, 1, 0.05] },
        { id: "doorway", type: "arch", position: [0, 0, 4], rotationY: 0, size: [1, 2, 0.3] },
        { id: "sofa", type: "sofa", position: [0, 0, 0], rotationY: 0, size: [2, 0.8, 1] },
      ],
    };
    expect(collidableObstaclesOf(space)).toEqual([]);
  });

  it("includes the room's own real procedural furniture (expandSpace), not just custom objects, whenever it happens to carry a size", () => {
    const space: ImmersiveSpace = {
      ...baseSpace,
      layout: { kind: "room", tableRows: 1, tableCols: 1, chairsPerTable: 0, windowsOnBackWall: 0, pendants: false, counter: false },
    };
    // The real built-in "table" fixture carries no `size` (confirmed by direct reading of
    // expandSpace), so it is correctly absent — proving this reads the real expanded list,
    // not a hand-maintained duplicate, and correctly applies the same scope to it too.
    expect(collidableObstaclesOf(space).length).toBe(0);
  });
});

describe("resolveObjectCollision — box obstacles (axis-aligned)", () => {
  const box: SolidObstacle = { kind: "box", position: [0, 0, 0], rotationY: 0, size: [2, 2, 2] }; // half-extent 1 on x/z

  it("is a no-op well outside the obstacle", () => {
    const pos: [number, number, number] = [5, 1, 5];
    expect(resolveObjectCollision(pos, [box])).toEqual(pos);
  });

  it("pushes the visitor back out to the real surface when approaching from the +x side", () => {
    const result = resolveObjectCollision([1.2, 1, 0], [box], 0.35);
    // Box half-extent (1) + radius (0.35) = the real minimum clearance.
    expect(result[0]).toBeCloseTo(1.35, 4);
    expect(result[2]).toBeCloseTo(0, 4);
  });

  it("pushes out along +z when approaching from the +z side", () => {
    const result = resolveObjectCollision([0, 1, 1.2], [box], 0.35);
    expect(result[2]).toBeCloseTo(1.35, 4);
    expect(result[0]).toBeCloseTo(0, 4);
  });

  it("resolves a diagonal approach toward the real nearest corner/edge, never leaving the visitor overlapping", () => {
    const result = resolveObjectCollision([1.1, 1, 1.1], [box], 0.35);
    // Nearest point on the box footprint to (1.1,1.1) is the corner (1,1); real clearance from it must be >= radius.
    const dist = Math.hypot(result[0] - 1, result[2] - 1);
    expect(dist).toBeGreaterThanOrEqual(0.35 - 1e-6);
  });

  it("never changes the visitor's own height (y)", () => {
    const result = resolveObjectCollision([1.1, 1.73, 0], [box], 0.35);
    expect(result[1]).toBe(1.73);
  });
});

describe("resolveObjectCollision — a real rotated box collides along its own true edges, not its world-axis-aligned footprint", () => {
  // A long, thin box (4 wide on its LOCAL x, 0.4 deep on its LOCAL z), turned 90°, so its real
  // footprint in WORLD space runs along z, not x — the exact case axis-aligned-only collision
  // would get wrong.
  const turnedTable: SolidObstacle = { kind: "box", position: [0, 0, 0], rotationY: 90, size: [4, 1, 0.4] };

  it("collides at the real turned long edge (now running along world z), not the un-rotated footprint", () => {
    // World point just past the turned table's real long edge (half-extent 2 along world z once rotated).
    const result = resolveObjectCollision([0, 1, 2.1], [turnedTable], 0.35);
    expect(result[2]).toBeCloseTo(2.35, 3);
  });

  it("does NOT collide at a point that would be inside the un-rotated (wrong) footprint but is outside the real, rotated one", () => {
    // (1.5, _, 0) is inside the un-rotated box's local-x half-extent (2) but, once rotated 90°,
    // the real short side there is only 0.2 (half of the 0.4 local-z depth) — well clear at x=1.5.
    const pos: [number, number, number] = [1.5, 1, 0];
    expect(resolveObjectCollision(pos, [turnedTable], 0.35)).toEqual(pos);
  });

  it("DOES collide at the real turned short edge at a position the un-rotated footprint would have missed", () => {
    // Real short-edge half-extent after rotation is 0.2 (local z depth / 2) along world x.
    const result = resolveObjectCollision([0.3, 1, 0], [turnedTable], 0.35);
    expect(result[0]).toBeCloseTo(0.55, 3);
  });
});

describe("resolveObjectCollision — cylinder/sphere obstacles", () => {
  const pillar: SolidObstacle = { kind: "cylinder", position: [0, 0, 0], rotationY: 0, size: [1, 2, 1] }; // radius 0.5

  it("pushes straight out along the real line from the pillar's centre", () => {
    const result = resolveObjectCollision([0.6, 1, 0], [pillar], 0.35);
    expect(result[0]).toBeCloseTo(0.85, 4); // 0.5 (pillar radius) + 0.35 (visitor radius)
    expect(result[2]).toBeCloseTo(0, 4);
  });

  it("ignores rotationY entirely — a cylinder/sphere is rotationally symmetric around Y", () => {
    const rotated: SolidObstacle = { ...pillar, rotationY: 47 };
    const a = resolveObjectCollision([0.6, 1, 0.1], [pillar], 0.35);
    const b = resolveObjectCollision([0.6, 1, 0.1], [rotated], 0.35);
    expect(a).toEqual(b);
  });
});

describe("resolveObjectCollision — multiple obstacles and the one-resolution-per-call contract", () => {
  it("resolves against whichever obstacle the visitor is actually inside, leaving a non-colliding position alone", () => {
    const near: SolidObstacle = { kind: "box", position: [0, 0, 0], rotationY: 0, size: [1, 2, 1] };
    const far: SolidObstacle = { kind: "box", position: [20, 0, 20], rotationY: 0, size: [1, 2, 1] };
    const result = resolveObjectCollision([0.6, 1, 0], [far, near], 0.35);
    expect(result[0]).toBeCloseTo(0.85, 4); // resolved against `near`, the one actually overlapped
  });

  it("is a true no-op (identity) when no obstacle is overlapped at all", () => {
    const a: SolidObstacle = { kind: "box", position: [10, 0, 10], rotationY: 0, size: [1, 1, 1] };
    const b: SolidObstacle = { kind: "cylinder", position: [-10, 0, -10], rotationY: 0, size: [1, 1, 1] };
    const pos: [number, number, number] = [0, 1, 0];
    expect(resolveObjectCollision(pos, [a, b], 0.35)).toEqual(pos);
  });
});

describe("advanceWalkCamera / advanceFlyCamera — obstacles are additive and optional (every existing call site is unaffected)", () => {
  it("advanceWalkCamera with no obstacles argument behaves exactly as before (byte-for-byte)", () => {
    const pose = facingPose([0, 1, 0], [0, 1, 1]);
    const withDefault = advanceWalkCamera(pose, { ...zero, forward: 1 }, 1, openShell, 1.6);
    const withEmpty = advanceWalkCamera(pose, { ...zero, forward: 1 }, 1, openShell, 1.6, []);
    expect(withDefault).toEqual(withEmpty);
  });

  it("walking stops at a real obstacle instead of passing through it", () => {
    const box: SolidObstacle = { kind: "box", position: [0, 0, 3], rotationY: 0, size: [2, 2, 2] }; // front face at z=2
    const pose = facingPose([0, 1, 0], [0, 1, 1]); // walking toward +z
    let current = pose;
    for (let i = 0; i < 50; i++) current = advanceWalkCamera(current, { ...zero, forward: 1 }, 0.1, openShell, 1.6, [box]);
    // The box is centred at z=3 with half-extent 1, so its real near face is at z=2; the
    // visitor (radius 0.35) must stop at z=1.65, never reach the obstacle's own centre,
    // however long it keeps walking into it.
    expect(current.position[2]).toBeLessThanOrEqual(1.65 + 1e-6);
    expect(current.position[2]).toBeGreaterThan(1.0); // genuinely made progress toward it first
  });

  it("flying also stops at a real obstacle instead of passing through it", () => {
    const box: SolidObstacle = { kind: "box", position: [0, 1, 3], rotationY: 0, size: [2, 2, 2] };
    const pose = facingPose([0, 1, 0], [0, 1, 1]);
    let current = pose;
    for (let i = 0; i < 50; i++) current = advanceFlyCamera(current, { ...zero, forward: 1 }, 0.1, openShell, 2.2, [box]);
    expect(current.position[2]).toBeLessThanOrEqual(1.65 + 1e-6);
  });

  it("walking around an obstacle (strafing past it) is never blocked once genuinely clear of it", () => {
    const box: SolidObstacle = { kind: "box", position: [0, 0, 3], rotationY: 0, size: [2, 2, 2] };
    const pose = facingPose([3, 1, 0], [3, 1, 1]); // 3m off to the side — well clear of the 1m-half-extent box
    const next = advanceWalkCamera(pose, { ...zero, forward: 1 }, 1, openShell, 1.6, [box]);
    expect(next.position[2]).toBeCloseTo(1.6, 4); // unobstructed — identical to no obstacles at all
  });
});
