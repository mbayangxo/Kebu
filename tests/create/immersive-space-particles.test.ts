/**
 * Schema/pure-math unit tests for a real, continuous particle emitter on any placed object
 * (`spaceParticlesSchema` / `SpaceObject.particles`, `particlePoseAt`, `particleSeedDirection`).
 * The real Three.js wiring — a `THREE.Points` system built from these same seeds, updated every
 * tick by calling this same pure function — needs a real browser and is verified in
 * `tests/create/e2e-space-block.spec.ts`, the same schema-here/rendering-there split this track
 * already uses for physics and rigged playback. Deliberately CPU-side pure math (no THREE/DOM
 * dependency) so the real per-frame update rule is testable headlessly, in plain Node.
 */
import { describe, expect, it } from "vitest";
import { immersiveSpaceSchema, particlePoseAt, particleSeedDirection, restaurantRoom, spaceObjectSchema, spaceParticlesSchema } from "@/lib/create/immersive-space";

describe("spaceParticlesSchema", () => {
  it("fills in every default from an empty object", () => {
    expect(spaceParticlesSchema.parse({})).toEqual({ count: 40, color: "#ffffff", size: 0.05, speed: 0.6, spreadDeg: 45, lifetimeSeconds: 2.5, gravity: 0.3 });
  });
  it("keeps an explicit non-default configuration instead of silently defaulting it", () => {
    const parsed = spaceParticlesSchema.parse({ count: 120, color: "#ff2200", size: 0.2, speed: 3, spreadDeg: 180, lifetimeSeconds: 6, gravity: -1.5 });
    expect(parsed).toEqual({ count: 120, color: "#ff2200", size: 0.2, speed: 3, spreadDeg: 180, lifetimeSeconds: 6, gravity: -1.5 });
  });
  it.each([
    ["count 0 (below the real minimum of 1)", { count: 0 }],
    ["count 201 (above the real 200 cap)", { count: 201 }],
    ["a 3-digit shorthand hex colour", { color: "#fff" }],
    ["a non-hex colour string", { color: "white" }],
    ["size 0 (below the real minimum)", { size: 0 }],
    ["speed -1 (negative is nonsensical for an outward speed)", { speed: -1 }],
    ["spreadDeg 181 (above the real 180° full-sphere cap)", { spreadDeg: 181 }],
    ["lifetimeSeconds 0 (a particle that never lives)", { lifetimeSeconds: 0 }],
    ["gravity 6 (above the real ±5 cap)", { gravity: 6 }],
  ])("rejects %s", (_label, patch) => {
    expect(spaceParticlesSchema.safeParse(patch).success).toBe(false);
  });
});

describe("particleSeedDirection", () => {
  it("every direction is a real unit vector (a genuine 3D direction, not a degenerate zero vector)", () => {
    for (let i = 0; i < 40; i++) {
      const [x, y, z] = particleSeedDirection(i, 40, 45);
      const length = Math.sqrt(x * x + y * y + z * z);
      expect(length).toBeCloseTo(1, 5);
    }
  });
  it("spreadDeg 0 sends every particle straight up — a real cone, not a hidden default angle", () => {
    for (let i = 0; i < 10; i++) {
      const [x, y, z] = particleSeedDirection(i, 10, 0);
      expect(x).toBeCloseTo(0, 10);
      expect(y).toBeCloseTo(1, 10);
      expect(z).toBeCloseTo(0, 10);
    }
  });
  it("spreadDeg 180 (a full sphere) produces directions genuinely below the equator too, not just an upward hemisphere", () => {
    const ys = Array.from({ length: 30 }, (_, i) => particleSeedDirection(i, 30, 180)[1]);
    expect(Math.min(...ys)).toBeLessThan(-0.3);
    expect(Math.max(...ys)).toBeGreaterThan(0.3);
  });
  it("different particle indices get different directions — independently animated, not a shared single stream", () => {
    const a = particleSeedDirection(0, 40, 45), b = particleSeedDirection(1, 40, 45);
    expect(a).not.toEqual(b);
  });
});

describe("particlePoseAt", () => {
  const particles = spaceParticlesSchema.parse({ speed: 2, gravity: 1, lifetimeSeconds: 2 });
  const seed = { direction: [1, 0, 0] as [number, number, number], speedScale: 1, phase: 0 };

  it("a particle genuinely moves from its own launch point as time elapses", () => {
    const start = particlePoseAt(particles, seed, 0);
    const mid = particlePoseAt(particles, seed, 1);
    expect(start.position).toEqual([0, 0, 0]);
    expect(mid.position[0]).toBeGreaterThan(0);
  });
  it("loops back to a fresh launch once its own lifetime elapses — a continuous fountain, not a one-shot burst", () => {
    const justBefore = particlePoseAt(particles, seed, 1.99);
    const justAfterWrap = particlePoseAt(particles, seed, 2.01);
    expect(justAfterWrap.position[0]).toBeLessThan(justBefore.position[0]);
    expect(justAfterWrap.position[0]).toBeCloseTo(particlePoseAt(particles, seed, 0.01).position[0], 5);
  });
  it("gravity genuinely pulls a vertically-launched particle back down over its own life, independent of speed/direction scaling", () => {
    const vertical = spaceParticlesSchema.parse({ speed: 1, gravity: 2, lifetimeSeconds: 4 });
    const verticalSeed = { direction: [0, 1, 0] as [number, number, number], speedScale: 1, phase: 0 };
    const rising = particlePoseAt(vertical, verticalSeed, 0.2);
    const peak = particlePoseAt(vertical, verticalSeed, 0.5);
    const falling = particlePoseAt(vertical, verticalSeed, 1.5);
    expect(rising.position[1]).toBeGreaterThan(0);
    expect(falling.position[1]).toBeLessThan(peak.position[1]);
  });
  it("a negative gravity drifts a particle upward instead (embers, bubbles) — the sign genuinely flips the real behavior", () => {
    const floaty = spaceParticlesSchema.parse({ speed: 0, gravity: -1, lifetimeSeconds: 5 });
    const upSeed = { direction: [0, 0, 0] as [number, number, number], speedScale: 1, phase: 0 };
    const later = particlePoseAt(floaty, upSeed, 2);
    expect(later.position[1]).toBeGreaterThan(0);
  });
  it("a different phase offsets where in its own cycle a particle starts — real per-particle independence, not every particle launching in lockstep", () => {
    const a = particlePoseAt(particles, { ...seed, phase: 0 }, 0.5);
    const b = particlePoseAt(particles, { ...seed, phase: 0.5 }, 0.5);
    expect(a.position).not.toEqual(b.position);
  });
  it("every returned position is always finite — never NaN/Infinity regardless of elapsed time", () => {
    for (const elapsed of [0, 0.001, 1, 2, 2.5, 100, 1e6]) {
      const pose = particlePoseAt(particles, seed, elapsed);
      expect(pose.alive).toBe(true);
      for (const v of pose.position) expect(Number.isFinite(v)).toBe(true);
    }
  });
});

describe("spaceObjectSchema.particles", () => {
  const base = { id: "obj-1", type: "box" as const, position: [0, 0, 0] as [number, number, number], rotationY: 0 };
  it("is optional — an object with no particles parses exactly as before this field existed", () => {
    expect(spaceObjectSchema.parse(base).particles).toBeUndefined();
  });
  it("round-trips a fully configured emitter, and coexists with physics/audio on the same object", () => {
    const particles = { count: 60, color: "#e9006b", size: 0.08, speed: 1.2, spreadDeg: 30, lifetimeSeconds: 3, gravity: 0.5 };
    const parsed = spaceObjectSchema.parse({ ...base, particles, physics: { mass: 1 }, audio: { url: "https://example.com/a.mp3" } });
    expect(parsed.particles).toEqual(particles);
    expect(parsed.physics?.mass).toBe(1);
    expect(parsed.audio?.url).toBe("https://example.com/a.mp3");
  });
});

describe("immersiveSpaceSchema with a particle-emitting object", () => {
  it("parses a whole, real space document (the existing restaurantRoom preset) with one sparkle emitter added to its objects", () => {
    const space = restaurantRoom();
    space.objects = [...space.objects, { id: "sparkle-1", type: "box", position: [0, 1, 0], rotationY: 0, particles: { count: 50, color: "#ffd27a", size: 0.03, speed: 0.4, spreadDeg: 60, lifetimeSeconds: 2, gravity: -0.2 } }];
    const parsed = immersiveSpaceSchema.parse(space);
    expect(parsed.objects.at(-1)!.particles?.count).toBe(50);
  });
});
