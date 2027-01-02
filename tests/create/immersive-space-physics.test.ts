/**
 * Headless unit tests for `buildPhysicsWorld`'s real cannon-es simulation
 * logic — gravity, collision, and a distance-constraint tether. cannon-es
 * is pure JS (no DOM/WebGL), so this exercises the EXACT same shape/offset/
 * constraint construction `immersive-space-three.ts`'s `buildSpace()` calls,
 * in plain Node, without needing a browser. What this does NOT prove: that
 * `buildSpace()`'s own `tick()` wiring correctly reads these bodies back
 * onto the right rendered object every frame — that part is browser/pixel
 * verified in `tests/create/e2e-space-block.spec.ts`, the same split this
 * track has used for every other model-editing feature (schema/mechanics
 * here, real rendering there).
 */
import { describe, expect, it } from "vitest";
import { buildPhysicsWorld, type PlainFootprint } from "@/lib/create/immersive-space-three";
import type { SpaceObject } from "@/lib/create/immersive-space";

const ROOM = { length: 10, width: 8, height: 4 };

function stepN(world: ReturnType<typeof buildPhysicsWorld>["world"], n: number, dt = 1 / 60) {
  for (let i = 0; i < n; i++) world.step(dt);
}

function body(physics: NonNullable<SpaceObject["physics"]>, extra: Partial<{ id: string; type: SpaceObject["type"]; position: [number, number, number]; size: [number, number, number]; scale: number; modelUrl: string }> = {}) {
  return {
    id: extra.id ?? "obj-1",
    type: extra.type ?? "box",
    position: extra.position ?? ([0, 2, 0] as [number, number, number]),
    size: extra.size,
    scale: extra.scale,
    modelUrl: extra.modelUrl,
    physics,
  };
}

describe("buildPhysicsWorld", () => {
  it("a dynamic box dropped above the floor falls under real gravity and settles sitting exactly on the floor (position.y -> 0), not above or below it", () => {
    const { world, bodies } = buildPhysicsWorld(ROOM, [body({ mass: 1 }, { position: [0, 2, 0], size: [0.6, 0.6, 0.6] })]);
    const b = bodies.get("obj-1")!;
    const y0 = b.position.y;
    stepN(world, 10);
    const yAfter10 = b.position.y;
    expect(yAfter10).toBeLessThan(y0); // genuinely fell, not a no-op
    stepN(world, 300); // plenty of time to settle
    expect(b.position.y).toBeGreaterThan(-0.02);
    expect(b.position.y).toBeLessThan(0.02); // resting on the floor at y=0, the same "floor anchor" convention every non-physics object already uses
  });

  it("a sphere and a cylinder settle on the floor the same way a box does (shape-specific collision, not one special-cased type)", () => {
    for (const [type, size] of [["sphere", [0.5, 0.5, 0.5] as [number, number, number]], ["cylinder", [0.4, 0.8, 0.4] as [number, number, number]]] as const) {
      const { world, bodies } = buildPhysicsWorld(ROOM, [body({ mass: 1 }, { type, position: [0, 3, 0], size })]);
      stepN(world, 300);
      const b = bodies.get("obj-1")!;
      expect(b.position.y, `${type} settle height`).toBeGreaterThan(-0.02);
      expect(b.position.y, `${type} settle height`).toBeLessThan(0.05);
    }
  });

  it("a model object sizes its collision shape from the given footprint (scaled), not a hardcoded guess", () => {
    const footprints = new Map<string, PlainFootprint>([["https://example.com/chair.glb", { min: [-0.3, 0, -0.3], max: [0.3, 1.2, 0.3] }]]);
    const { world, bodies } = buildPhysicsWorld(ROOM, [body({ mass: 1 }, { type: "model", position: [0, 3, 0], modelUrl: "https://example.com/chair.glb", scale: 1 })], footprints);
    stepN(world, 300);
    // Settles on the floor regardless of its own height — the floor-anchor
    // offset (half the footprint's own height) is exactly what keeps this
    // true for any footprint size, which is the real thing being proven.
    expect(bodies.get("obj-1")!.position.y).toBeGreaterThan(-0.02);
    expect(bodies.get("obj-1")!.position.y).toBeLessThan(0.02);
  });

  it("a static body (mass 0) never moves under gravity, with or without stepping", () => {
    const { world, bodies } = buildPhysicsWorld(ROOM, [body({ mass: 0 }, { position: [1, 1, 1] })]);
    stepN(world, 200);
    const b = bodies.get("obj-1")!;
    expect(b.position.x).toBeCloseTo(1, 5);
    expect(b.position.y).toBeCloseTo(1, 5);
    expect(b.position.z).toBeCloseTo(1, 5);
  });

  it("real object-to-object collision: a box dropped onto an already-resting box settles ON TOP of it, not through it", () => {
    const { world, bodies } = buildPhysicsWorld(ROOM, [
      body({ mass: 0 }, { id: "base", position: [0, 0, 0], size: [1, 0.5, 1] }), // static, settled at y=0, top surface at world y=0.5
      body({ mass: 1 }, { id: "top", position: [0, 3, 0], size: [0.5, 0.5, 0.5] }),
    ]);
    stepN(world, 400);
    const top = bodies.get("top")!;
    // The falling box's own floor-anchor convention means its position.y is
    // where ITS bottom face sits — resting on the base box's top surface
    // (world y=0.5) means top.position.y should settle near 0.5, nowhere
    // near 0 (which would mean it tunnelled straight through the base).
    expect(top.position.y).toBeGreaterThan(0.4);
    expect(top.position.y).toBeLessThan(0.6);
  });

  it("a tethered body stays bounded near its anchor under gravity (real distance constraint), while an identical untethered body at the same start just falls away from that same point", () => {
    const anchor: [number, number, number] = [0, 3, 0];
    const start: [number, number, number] = [1, 2.5, 0];
    const tethered = buildPhysicsWorld(ROOM, [body({ mass: 1, tetherTo: anchor }, { position: start, size: [0.3, 0.3, 0.3] })]);
    const free = buildPhysicsWorld(ROOM, [body({ mass: 1 }, { position: start, size: [0.3, 0.3, 0.3] })]);
    stepN(tethered.world, 180);
    stepN(free.world, 180);
    const tb = tethered.bodies.get("obj-1")!;
    const fb = free.bodies.get("obj-1")!;
    const dist = (p: { x: number; y: number; z: number }) => Math.hypot(p.x - anchor[0], p.y - anchor[1], p.z - anchor[2]);
    const startDist = Math.hypot(start[0] - anchor[0], start[1] - anchor[1], start[2] - anchor[2]);
    // Tethered: a real DistanceConstraint holds it near its original
    // distance from the anchor (some solver slack, but nowhere near free
    // fall) — it hangs/swings, it does not plummet to the floor.
    expect(dist(tb.position)).toBeLessThan(startDist * 1.5);
    expect(tb.position.y).toBeGreaterThan(0.3); // nowhere near the floor
    // The untethered twin, from the exact same start, is NOT held near the
    // anchor — it falls to the floor like the very first test, proving the
    // tether above is doing real constraining work, not a coincidence of
    // the starting position.
    expect(dist(fb.position)).toBeGreaterThan(startDist * 1.5);
    expect(fb.position.y).toBeLessThan(0.2);
  });

  it("mass 0 with a tetherTo is simply ignored (a static body has nothing to swing) — it does not throw and does not move", () => {
    const { world, bodies } = buildPhysicsWorld(ROOM, [body({ mass: 0, tetherTo: [0, 3, 0] }, { position: [1, 1, 1] })]);
    expect(() => stepN(world, 60)).not.toThrow();
    const b = bodies.get("obj-1")!;
    expect(b.position.x).toBeCloseTo(1, 5);
    expect(b.position.y).toBeCloseTo(1, 5);
  });

  it("a custom restitution makes a dropped ball bounce measurably higher than a near-zero-restitution one, from the same drop height", () => {
    const bouncy = buildPhysicsWorld(ROOM, [body({ mass: 1, restitution: 0.9 }, { type: "sphere", position: [0, 2, 0], size: [0.3, 0.3, 0.3] })]);
    const dead = buildPhysicsWorld(ROOM, [body({ mass: 1, restitution: 0.02 }, { type: "sphere", position: [0, 2, 0], size: [0.3, 0.3, 0.3] })]);
    let bouncyPeakAfterFirstBounce = -Infinity;
    let deadPeakAfterFirstBounce = -Infinity;
    let bouncyWasFalling = false;
    let deadWasFalling = false;
    let prevBouncyY = 2, prevDeadY = 2;
    for (let i = 0; i < 180; i++) {
      stepN(bouncy.world, 1);
      stepN(dead.world, 1);
      const by = bouncy.bodies.get("obj-1")!.position.y;
      const dy = dead.bodies.get("obj-1")!.position.y;
      if (by < prevBouncyY) bouncyWasFalling = true;
      if (bouncyWasFalling && by > prevBouncyY) bouncyPeakAfterFirstBounce = Math.max(bouncyPeakAfterFirstBounce, by);
      if (dy < prevDeadY) deadWasFalling = true;
      if (deadWasFalling && dy > prevDeadY) deadPeakAfterFirstBounce = Math.max(deadPeakAfterFirstBounce, dy);
      prevBouncyY = by;
      prevDeadY = dy;
    }
    expect(bouncyPeakAfterFirstBounce).toBeGreaterThan(deadPeakAfterFirstBounce + 0.1);
  });

  it("ignores a type with no derivable collision shape — built-in fixtures and 'plane'/'arch' primitives never reach buildPhysicsWorld, by the caller's own filter, but passing one through here still produces a usable (box-shaped) body rather than throwing", () => {
    expect(() => buildPhysicsWorld(ROOM, [body({ mass: 1 }, { type: "pendant", position: [0, 2, 0] })])).not.toThrow();
  });
});

const ANNEX_ROOM = { length: 12, width: 8, height: 3.2 };
const KITCHEN = {
  id: "kitchen",
  name: "Kitchen",
  attach: "north" as const,
  length: 6,
  width: 6,
  height: 3.2,
  doorwayWidth: 1.4,
  doorwayHeight: 2.2,
};

describe("buildPhysicsWorld adjoining rooms", () => {
  it("settles a dropped box on the annex floor and keeps it inside that room", () => {
    const { world, bodies } = buildPhysicsWorld(
      ANNEX_ROOM,
      [body({ mass: 1 }, { position: [0, 2, -9], size: [0.4, 0.4, 0.4] })],
      new Map(),
      [KITCHEN],
    );
    stepN(world, 300);
    const b = bodies.get("obj-1")!;
    expect(b.position.y).toBeGreaterThan(-0.02);
    expect(b.position.y).toBeLessThan(0.05);
    expect(b.position.z).toBeLessThan(-6.2);
    expect(b.position.z).toBeGreaterThan(-11.8);
    expect(Math.abs(b.position.x)).toBeLessThan(2.8);
  });

  it("stops a box driven at the annex far wall instead of letting it leave the building", () => {
    const { world, bodies } = buildPhysicsWorld(
      ANNEX_ROOM,
      [body({ mass: 1, friction: 0 }, { position: [0, 0.3, -9], size: [0.4, 0.4, 0.4] })],
      new Map(),
      [KITCHEN],
    );
    stepN(world, 80);
    const far = bodies.get("obj-1")!;
    for (let i = 0; i < 180; i++) {
      far.wakeUp();
      far.velocity.set(0, 0, -4);
      world.step(1 / 60);
    }
    expect(far.position.z).toBeLessThan(-10.5);
    expect(far.position.z).toBeGreaterThan(-12);
  });

  it("lets a box pass through the doorway and keeps a box beside the doorway in the main room", () => {
    const through = buildPhysicsWorld(
      ANNEX_ROOM,
      [body({ mass: 1, friction: 0 }, { position: [0, 0.3, -5.4], size: [0.3, 0.3, 0.3] })],
      new Map(),
      [KITCHEN],
    );
    stepN(through.world, 40);
    const passer = through.bodies.get("obj-1")!;
    for (let i = 0; i < 120; i++) {
      passer.wakeUp();
      passer.velocity.set(0, 0, -3);
      through.world.step(1 / 60);
    }
    expect(passer.position.z).toBeLessThan(-6.3);

    const blocked = buildPhysicsWorld(
      ANNEX_ROOM,
      [body({ mass: 1, friction: 0 }, { id: "side", position: [2.4, 0.3, -5.4], size: [0.3, 0.3, 0.3] })],
      new Map(),
      [KITCHEN],
    );
    stepN(blocked.world, 40);
    const sider = blocked.bodies.get("side")!;
    for (let i = 0; i < 120; i++) {
      sider.wakeUp();
      sider.velocity.set(0, 0, -3);
      blocked.world.step(1 / 60);
    }
    expect(sider.position.z).toBeGreaterThan(-6.05);
  });
});

describe("buildPhysicsWorld outdoor and building", () => {
  it("settles a dropped box on outdoor ground and stops it at the plot edge", () => {
    const plot = { length: 16, width: 12, height: 8 };
    const { world, bodies } = buildPhysicsWorld(plot, [body({ mass: 1, friction: 0 }, { position: [0, 2, 0], size: [0.4, 0.4, 0.4] })], new Map(), [], "outdoor");
    stepN(world, 300);
    const dropped = bodies.get("obj-1")!;
    expect(dropped.position.y).toBeGreaterThan(-0.02);
    expect(dropped.position.y).toBeLessThan(0.05);
    for (let i = 0; i < 180; i++) {
      dropped.wakeUp();
      dropped.velocity.set(0, 0, -4);
      world.step(1 / 60);
    }
    expect(dropped.position.z).toBeGreaterThan(-8.2);
    expect(dropped.position.z).toBeLessThan(-6);
  });

  it("lets a box leave a building through the front door and keeps a box beside the door inside", () => {
    const hall = { length: 10, width: 8, height: 3.4 };
    const through = buildPhysicsWorld(hall, [body({ mass: 1, friction: 0 }, { position: [0, 0.3, -4.2], size: [0.3, 0.3, 0.3] })], new Map(), [], "building");
    stepN(through.world, 40);
    const passer = through.bodies.get("obj-1")!;
    for (let i = 0; i < 140; i++) {
      passer.wakeUp();
      passer.velocity.set(0, 0, -3);
      through.world.step(1 / 60);
    }
    expect(passer.position.z).toBeLessThan(-5.4);

    const blocked = buildPhysicsWorld(hall, [body({ mass: 1, friction: 0 }, { id: "side", position: [2.4, 0.3, -4.2], size: [0.3, 0.3, 0.3] })], new Map(), [], "building");
    stepN(blocked.world, 40);
    const sider = blocked.bodies.get("side")!;
    for (let i = 0; i < 140; i++) {
      sider.wakeUp();
      sider.velocity.set(0, 0, -3);
      blocked.world.step(1 / 60);
    }
    expect(sider.position.z).toBeGreaterThan(-5.05);
  });
});

