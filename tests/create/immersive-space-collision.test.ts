import { describe, expect, it } from "vitest";
import {
  advanceFlyCamera,
  advanceWalkCamera,
  collidableObstaclesOf,
  initialSpawnExemptions,
  overlapsCollidableObstacle,
  resolveObjectCollision,
  restaurantRoom,
  updateSpawnExemptions,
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

  it("excludes types with no well-defined floor footprint even with a size present (plane, arch — and wall-mounted/ceiling fixtures this module's height-agnostic math would get wrong)", () => {
    const space: ImmersiveSpace = {
      ...baseSpace,
      objects: [
        { id: "screen", type: "plane", position: [0, 1, -4], rotationY: 0, size: [2, 1, 0.05] },
        { id: "doorway", type: "arch", position: [0, 0, 4], rotationY: 0, size: [1, 2, 0.3] },
        { id: "art", type: "frame", position: [0, 0, 0], rotationY: 0, size: [0.8, 1, 0.04] },
        { id: "sign", type: "billboard", position: [1, 0, 1], rotationY: 0, size: [3, 1.7, 0.2] },
        { id: "light", type: "pendant", position: [2, 0, 2], rotationY: 0 },
      ],
    };
    expect(collidableObstaclesOf(space)).toEqual([]);
  });

  it("gives an unloaded imported model the same 0.4m placeholder the renderer draws, and the measured footprint times scale once the mesh is known", () => {
    const space: ImmersiveSpace = {
      ...baseSpace,
      objects: [
        { id: "vehicle", type: "model", position: [3, 0, 3], rotationY: 0, modelUrl: "https://example.com/x.glb", scale: 2, size: [9, 9, 9] },
      ],
    };
    expect(collidableObstaclesOf(space)).toEqual([
      { id: "vehicle", kind: "box", position: [3, 0, 3], rotationY: 0, size: [0.4, 0.4, 0.4] },
    ]);
    const footprints = new Map([["https://example.com/x.glb", { min: [-1, 0, -0.5] as [number, number, number], max: [1, 2, 0.5] as [number, number, number] }]]);
    expect(collidableObstaclesOf(space, footprints)).toEqual([
      { id: "vehicle", kind: "box", position: [3, 0, 3], rotationY: 0, size: [4, 4, 2] },
    ]);
  });

  it("includes the room's own real procedural furniture (expandSpace), not just custom objects — the real built-in table/chair fixtures get their own real default footprint even though they carry no author `size`", () => {
    const space: ImmersiveSpace = {
      ...baseSpace,
      layout: { kind: "room", tableRows: 1, tableCols: 1, chairsPerTable: 1, windowsOnBackWall: 0, pendants: false, counter: false },
    };
    // The real built-in "table"/"chair" fixtures carry no author `size` (confirmed by direct
    // reading of expandSpace) but DO have a real, renderer-derived default footprint —
    // proving this reads the real expanded list, not a hand-maintained duplicate.
    const obstacles = collidableObstaclesOf(space);
    expect(obstacles.map((o) => o.kind).sort()).toEqual(["box", "cylinder"]); // table (cylinder) + one chair (box)
  });
});

describe("collidableObstaclesOf — built-in furniture fixtures get a real default footprint (D34 follow-up: non-size furniture was not collidable at all)", () => {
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

  it("gives sofa/counter/television a real box footprint even with no author size, and never consults an author-set size for these (the renderer itself ignores it)", () => {
    const space: ImmersiveSpace = {
      ...baseSpace,
      objects: [
        { id: "couch", type: "sofa", position: [0, 0, 0], rotationY: 0 },
        { id: "bar", type: "counter", position: [2, 0, 2], rotationY: 90 },
        // An author-set size on a type the renderer ignores it for must not leak into collision
        // either — using it here would silently diverge from what the visitor actually sees.
        { id: "tv", type: "television", position: [4, 0, 4], rotationY: 0, size: [99, 99, 99] },
      ],
    };
    const obstacles = collidableObstaclesOf(space);
    expect(obstacles).toHaveLength(3);
    expect(obstacles.find((o) => o.position[0] === 0)).toEqual({ id: "couch", kind: "box", position: [0, 0, 0], rotationY: 0, size: [2.2, 0.75, 0.9] });
    expect(obstacles.find((o) => o.position[0] === 2)).toEqual({ id: "bar", kind: "box", position: [2, 0, 2], rotationY: 90, size: [2.4, 1.1, 0.6] });
    expect(obstacles.find((o) => o.position[0] === 4)).toEqual({ id: "tv", kind: "box", position: [4, 0, 4], rotationY: 0, size: [1.02, 0.9, 0.56] }); // the fixed default, NOT [99,99,99]
  });

  it("gives table/floor-lamp a real cylinder footprint (both are genuinely circular in the renderer)", () => {
    const space: ImmersiveSpace = {
      ...baseSpace,
      objects: [
        { id: "dining", type: "table", position: [0, 0, 0], rotationY: 0 },
        { id: "lamp", type: "floor-lamp", position: [3, 0, 3], rotationY: 0 },
      ],
    };
    const obstacles = collidableObstaclesOf(space);
    expect(obstacles).toEqual([
      { id: "dining", kind: "cylinder", position: [0, 0, 0], rotationY: 0, size: [1, 0.74, 1] },
      { id: "lamp", kind: "cylinder", position: [3, 0, 3], rotationY: 0, size: [0.36, 1.7, 0.36] },
    ]);
  });

  it("shelf uses its own real author size when set, falling back to the renderer's own default otherwise — the one built-in fixture where the two sources must agree", () => {
    const space: ImmersiveSpace = {
      ...baseSpace,
      objects: [
        { id: "custom-shelf", type: "shelf", position: [0, 0, 0], rotationY: 0, size: [1.5, 0.4, 0.3] },
        { id: "default-shelf", type: "shelf", position: [5, 0, 5], rotationY: 0 },
      ],
    };
    const obstacles = collidableObstaclesOf(space);
    expect(obstacles.find((o) => o.position[0] === 0)?.size).toEqual([1.5, 0.4, 0.3]);
    expect(obstacles.find((o) => o.position[0] === 5)?.size).toEqual([2, 0.5, 0.4]); // the renderer's own fallback
  });
});

describe("initialSpawnExemptions / updateSpawnExemptions — the real, universal fix for a camera that spawns already overlapping an obstacle", () => {
  it("exempts exactly the obstacle(s) actually overlapped at spawn, nothing else", () => {
    const overlapping: SolidObstacle = { id: "overlapping", kind: "box", position: [0, 0, 0], rotationY: 0, size: [2, 2, 2] };
    const clear: SolidObstacle = { id: "clear", kind: "box", position: [20, 0, 20], rotationY: 0, size: [2, 2, 2] };
    const exempt = initialSpawnExemptions([0.2, 1, 0], [overlapping, clear], 0.35);
    expect(exempt).toEqual(new Set(["overlapping"]));
  });

  it("is empty when nothing is overlapped at spawn — the common case, which must stay fully collision-enforced from frame one", () => {
    const box: SolidObstacle = { id: "box", kind: "box", position: [20, 0, 20], rotationY: 0, size: [2, 2, 2] };
    expect(initialSpawnExemptions([0, 1, 0], [box], 0.35)).toEqual(new Set());
  });

  it("resolveObjectCollision never pushes against an exempt obstacle, however deep the overlap — the exact mechanism that keeps an authored cinematic stop visually unchanged", () => {
    const box: SolidObstacle = { id: "chair", kind: "box", position: [0, 0, 0], rotationY: 0, size: [2, 2, 2] };
    const spawnPos: [number, number, number] = [0.2, 1, 0]; // deep inside the box's own footprint
    const exempt = initialSpawnExemptions(spawnPos, [box], 0.35);
    // Without exemption this would push the visitor straight out; with it, position is untouched.
    expect(resolveObjectCollision(spawnPos, [box], 0.35, exempt)).toEqual(spawnPos);
    expect(resolveObjectCollision(spawnPos, [box], 0.35)).not.toEqual(spawnPos); // the same call with no exempt set DOES push — proving the exemption, not the math, is what changed
  });

  it("updateSpawnExemptions drops an obstacle's exemption once the visitor has genuinely moved clear of it, and only that one", () => {
    const a: SolidObstacle = { id: "a", kind: "box", position: [0, 0, 0], rotationY: 0, size: [2, 2, 2] };
    const b: SolidObstacle = { id: "b", kind: "box", position: [20, 0, 20], rotationY: 0, size: [2, 2, 2] };
    const exempt = initialSpawnExemptions([0.2, 1, 0], [a, b], 0.35); // overlapping only `a`
    expect(exempt).toEqual(new Set(["a"]));
    // Still inside `a`'s footprint — the exemption must hold.
    expect(updateSpawnExemptions([0.5, 1, 0], [a, b], exempt, 0.35)).toEqual(new Set(["a"]));
    // Genuinely clear of `a` now (real clearance is half-extent 1 + radius 0.35 = 1.35).
    expect(updateSpawnExemptions([1.4, 1, 0], [a, b], exempt, 0.35)).toEqual(new Set());
  });

  it("a cleared obstacle collides normally again on return — the exemption never comes back for the same obstacle", () => {
    const box: SolidObstacle = { id: "chair", kind: "box", position: [0, 0, 0], rotationY: 0, size: [2, 2, 2] };
    let exempt = initialSpawnExemptions([0.2, 1, 0], [box], 0.35); // spawned inside it
    expect(resolveObjectCollision([0.2, 1, 0], [box], 0.35, exempt)).toEqual([0.2, 1, 0]); // exempt: untouched
    exempt = updateSpawnExemptions([1.5, 1, 0], [box], exempt, 0.35); // walked clear
    expect(exempt).toEqual(new Set());
    // Walking back into the very same chair is now blocked like any ordinary obstacle.
    const result = resolveObjectCollision([0.2, 1, 0], [box], 0.35, exempt);
    expect(result).not.toEqual([0.2, 1, 0]);
    expect(result[0]).toBeCloseTo(1.35, 4);
  });

  it("updateSpawnExemptions returns the exact same reference when nothing changed — a real optimisation, not just a correctness nicety, for a caller that stores this per-frame", () => {
    const box: SolidObstacle = { id: "box", kind: "box", position: [0, 0, 0], rotationY: 0, size: [2, 2, 2] };
    const exempt = initialSpawnExemptions([0.2, 1, 0], [box], 0.35);
    const updated = updateSpawnExemptions([0.3, 1, 0], [box], exempt, 0.35); // still inside, nothing changes
    expect(updated).toBe(exempt);
  });
});

describe("advanceWalkCamera / advanceFlyCamera — the exempt parameter is additive and optional, same contract as obstacles", () => {
  it("a spawn-exempt obstacle does not block the first walk step, but blocks normally once re-approached after clearing it", () => {
    const chair: SolidObstacle = { id: "chair", kind: "box", position: [0.5, 0, 0], rotationY: 0, size: [1, 1, 1] }; // half-extent 0.5
    const pose = facingPose([0.55, 1, 0], [1.55, 1, 0]); // looking along +x, spawned just inside the chair's own footprint
    const exempt = initialSpawnExemptions(pose.position, [chair], 0.35);
    expect(exempt.size).toBe(1);
    // Walking "backward" (away from the chair) must make real progress, not be blocked on frame one.
    const next = advanceWalkCamera(pose, { forward: -1, strafe: 0, rise: 0 }, 1, openShell, 1.6, [chair], exempt);
    expect(next.position[0]).toBeLessThan(pose.position[0]);
  });
});

describe("resolveObjectCollision — box obstacles (axis-aligned)", () => {
  const box: SolidObstacle = { id: "box", kind: "box", position: [0, 0, 0], rotationY: 0, size: [2, 2, 2] }; // half-extent 1 on x/z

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
  const turnedTable: SolidObstacle = { id: "turned-table", kind: "box", position: [0, 0, 0], rotationY: 90, size: [4, 1, 0.4] };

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
  const pillar: SolidObstacle = { id: "pillar", kind: "cylinder", position: [0, 0, 0], rotationY: 0, size: [1, 2, 1] }; // radius 0.5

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

describe("resolveObjectCollision — multiple obstacles", () => {
  it("resolves against whichever obstacle the visitor is actually inside, leaving a non-colliding position alone", () => {
    const near: SolidObstacle = { id: "near", kind: "box", position: [0, 0, 0], rotationY: 0, size: [1, 2, 1] };
    const far: SolidObstacle = { id: "far", kind: "box", position: [20, 0, 20], rotationY: 0, size: [1, 2, 1] };
    const result = resolveObjectCollision([0.6, 1, 0], [far, near], 0.35);
    expect(result[0]).toBeCloseTo(0.85, 4); // resolved against `near`, the one actually overlapped
  });

  it("pushes out of every overlapping obstacle in one call", () => {
    const left: SolidObstacle = { id: "left", kind: "box", position: [-0.4, 0, 0], rotationY: 0, size: [1, 2, 2] };
    const right: SolidObstacle = { id: "right", kind: "box", position: [0.4, 0, 0], rotationY: 0, size: [1, 2, 2] };
    const result = resolveObjectCollision([0, 1, 0], [left, right], 0.35);
    expect(overlapsCollidableObstacle(result, [left, right], 0.35)).toBe(false);
    expect(result).not.toEqual([0, 1, 0]);
  });

  it("is a true no-op (identity) when no obstacle is overlapped at all", () => {
    const a: SolidObstacle = { id: "a", kind: "box", position: [10, 0, 10], rotationY: 0, size: [1, 1, 1] };
    const b: SolidObstacle = { id: "b", kind: "cylinder", position: [-10, 0, -10], rotationY: 0, size: [1, 1, 1] };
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

  it("walking cannot clip through a gap narrower than the visitor", () => {
    const left: SolidObstacle = { id: "left", kind: "box", position: [-0.6, 0, 0], rotationY: 0, size: [1, 2, 1] };
    const right: SolidObstacle = { id: "right", kind: "box", position: [0.6, 0, 0], rotationY: 0, size: [1, 2, 1] };
    // Inner faces at x=-0.1 and x=0.1: a 0.2m gap, narrower than 2 * 0.35.
    let pose = facingPose([0, 1, -2], [0, 1, 1]);
    for (let i = 0; i < 40; i++) pose = advanceWalkCamera(pose, { ...zero, forward: 1 }, 0.1, openShell, 1.6, [left, right]);
    expect(pose.position[2]).toBeLessThan(-0.5);
  });

  it("walking passes through a gap wider than the visitor", () => {
    const left: SolidObstacle = { id: "left", kind: "box", position: [-1.3, 0, 0], rotationY: 0, size: [1, 2, 1] };
    const right: SolidObstacle = { id: "right", kind: "box", position: [1.3, 0, 0], rotationY: 0, size: [1, 2, 1] };
    let pose = facingPose([0, 1, -2], [0, 1, 1]);
    for (let i = 0; i < 40; i++) pose = advanceWalkCamera(pose, { ...zero, forward: 1 }, 0.1, openShell, 1.6, [left, right]);
    expect(pose.position[2]).toBeGreaterThan(0.6);
  });

  it("walking stops at an imported model instead of passing through it", () => {
    const model: SolidObstacle = { id: "vehicle", kind: "box", position: [0, 0, 3], rotationY: 0, size: [2, 1.5, 2] };
    let pose = facingPose([0, 1, 0], [0, 1, 1]);
    for (let i = 0; i < 50; i++) pose = advanceWalkCamera(pose, { ...zero, forward: 1 }, 0.1, openShell, 1.6, [model]);
    expect(pose.position[2]).toBeLessThanOrEqual(1.65 + 1e-6);
    expect(pose.position[2]).toBeGreaterThan(1.0);
  });

  it("walking stops at a real obstacle instead of passing through it", () => {
    const box: SolidObstacle = { id: "crate", kind: "box", position: [0, 0, 3], rotationY: 0, size: [2, 2, 2] }; // front face at z=2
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
    const box: SolidObstacle = { id: "crate", kind: "box", position: [0, 1, 3], rotationY: 0, size: [2, 2, 2] };
    const pose = facingPose([0, 1, 0], [0, 1, 1]);
    let current = pose;
    for (let i = 0; i < 50; i++) current = advanceFlyCamera(current, { ...zero, forward: 1 }, 0.1, openShell, 2.2, [box]);
    expect(current.position[2]).toBeLessThanOrEqual(1.65 + 1e-6);
  });

  it("restaurant stop-0 can walk the last centimetres up to the dining table", () => {
    const space = restaurantRoom();
    const obstacles = collidableObstaclesOf(space);
    const start = space.stops[0]!.camera;
    let pose: CameraPose = { position: [...start.position] as [number, number, number], target: [...start.target] as [number, number, number], fov: start.fov };
    let exempt = initialSpawnExemptions(pose.position, obstacles);
    const beforeZ = pose.position[2];
    for (let i = 0; i < 20; i++) {
      pose = advanceWalkCamera(pose, { ...zero, forward: 1 }, 0.05, space.shell, 1.6, obstacles, exempt, space.annexes ?? []);
      exempt = updateSpawnExemptions(pose.position, obstacles, exempt);
    }
    expect(beforeZ - pose.position[2]).toBeGreaterThan(0.01);
    expect(beforeZ - pose.position[2]).toBeLessThan(0.15);
    expect(pose.position[2]).toBeGreaterThan(5.34);
  });

  it("walking around an obstacle (strafing past it) is never blocked once genuinely clear of it", () => {
    const box: SolidObstacle = { id: "crate", kind: "box", position: [0, 0, 3], rotationY: 0, size: [2, 2, 2] };
    const pose = facingPose([3, 1, 0], [3, 1, 1]); // 3m off to the side — well clear of the 1m-half-extent box
    const next = advanceWalkCamera(pose, { ...zero, forward: 1 }, 1, openShell, 1.6, [box]);
    expect(next.position[2]).toBeCloseTo(1.6, 4); // unobstructed — identical to no obstacles at all
  });
});
