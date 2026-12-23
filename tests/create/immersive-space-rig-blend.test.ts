/**
 * Headless unit tests for `setupModelAnimations`'s real three.js
 * AnimationMixer wiring — clip blending by weight and pause/scrub.
 * AnimationMixer/AnimationClip/AnimationAction are pure math/object-graph
 * code (no DOM/WebGL), so this exercises the EXACT same wiring
 * `immersive-space-three.ts`'s `buildSpace()` calls, in plain Node,
 * without needing a browser. What this does NOT prove: that
 * `buildSpace()` correctly reads `o.animationBlend`/`o.animationScrub`
 * off a real SpaceObject and reaches this function at all, or that the
 * inspector UI can set those fields — those are browser/pixel-verified in
 * `tests/create/e2e-space-block.spec.ts`, the same split this track has
 * used for every other feature (schema/mechanics here, real rendering
 * there).
 */
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { setupModelAnimations } from "@/lib/create/immersive-space-three";

/** Two clips moving the SAME property in OPPOSITE directions, so a blend's result is an unambiguous, precisely predictable weighted average — not a coincidence of both clips agreeing. */
function makeClips() {
  const up = new THREE.AnimationClip("Up", 1, [new THREE.VectorKeyframeTrack(".position", [0, 1], [0, 0, 0, 1, 0, 0])]);
  const down = new THREE.AnimationClip("Down", 1, [new THREE.VectorKeyframeTrack(".position", [0, 1], [0, 0, 0, -1, 0, 0])]);
  return [up, down];
}

describe("setupModelAnimations", () => {
  it("no clip selected (undefined, or an out-of-range index) returns no actions and never throws", () => {
    const obj = new THREE.Object3D();
    const mixer = new THREE.AnimationMixer(obj);
    expect(setupModelAnimations(mixer, makeClips(), {})).toEqual([]);
    expect(setupModelAnimations(mixer, makeClips(), { clip: 5 })).toEqual([]);
  });

  it("a single clip plays at full weight and genuinely advances the object over time", () => {
    const obj = new THREE.Object3D();
    const mixer = new THREE.AnimationMixer(obj);
    const actions = setupModelAnimations(mixer, makeClips(), { clip: 0 });
    expect(actions).toHaveLength(1);
    expect(actions[0]!.getEffectiveWeight()).toBe(1);
    expect(actions[0]!.paused).toBe(false);
    mixer.update(0.5);
    expect(obj.position.x).toBeCloseTo(0.5, 5); // "Up" clip, half way to x=1
  });

  it("a blended second clip produces a genuine weighted average, not a coincidence — verified against two clips moving the same property in opposite directions", () => {
    for (const [weight, expectedX] of [[0, 0.5], [0.3, 0.2], [0.5, 0], [1, -0.5]] as const) {
      const obj = new THREE.Object3D();
      const mixer = new THREE.AnimationMixer(obj);
      const actions = setupModelAnimations(mixer, makeClips(), { clip: 0, blend: { clip: 1, weight } });
      expect(actions).toHaveLength(2);
      expect(actions[0]!.getEffectiveWeight()).toBeCloseTo(1 - weight, 5);
      expect(actions[1]!.getEffectiveWeight()).toBeCloseTo(weight, 5);
      actions[0]!.time = 0.5;
      actions[1]!.time = 0.5;
      mixer.update(0);
      expect(obj.position.x, `weight ${weight}`).toBeCloseTo(expectedX, 4);
    }
  });

  it("a blend whose own clip index is out of range is treated as no blend at all — the primary clip keeps full weight, not a crash or a silently-zeroed primary", () => {
    const obj = new THREE.Object3D();
    const mixer = new THREE.AnimationMixer(obj);
    const actions = setupModelAnimations(mixer, makeClips(), { clip: 0, blend: { clip: 9, weight: 0.5 } });
    expect(actions).toHaveLength(1);
    expect(actions[0]!.getEffectiveWeight()).toBe(1);
  });

  it("a blend weight outside 0–1 is clamped, not passed through raw (defensive, even though the schema already bounds it)", () => {
    const obj = new THREE.Object3D();
    const mixer = new THREE.AnimationMixer(obj);
    const over = setupModelAnimations(mixer, makeClips(), { clip: 0, blend: { clip: 1, weight: 5 } });
    expect(over[1]!.getEffectiveWeight()).toBe(1);
    expect(over[0]!.getEffectiveWeight()).toBe(0);
    const under = setupModelAnimations(new THREE.AnimationMixer(new THREE.Object3D()), makeClips(), { clip: 0, blend: { clip: 1, weight: -5 } });
    expect(under[1]!.getEffectiveWeight()).toBe(0);
    expect(under[0]!.getEffectiveWeight()).toBe(1);
  });

  it("a scrub time pauses the clip at an exact pose and repeated mixer.update() calls never move it again — a real pause, not a one-time snapshot", () => {
    const obj = new THREE.Object3D();
    const mixer = new THREE.AnimationMixer(obj);
    const actions = setupModelAnimations(mixer, makeClips(), { clip: 0, scrub: 0.25 });
    expect(actions[0]!.paused).toBe(true);
    mixer.update(0);
    const x1 = obj.position.x;
    expect(x1).toBeCloseTo(0.25, 5); // "Up" clip at t=0.25 of a 0→1 ramp over 1s
    for (let i = 0; i < 10; i++) mixer.update(0.3);
    expect(obj.position.x).toBeCloseTo(x1, 6); // still exactly where it was paused
  });

  it("a scrub time beyond the clip's own duration wraps (modulo), the same pose as the equivalent wrapped time — not an error and not frozen at the clip's end", () => {
    const obj1 = new THREE.Object3D();
    const mixer1 = new THREE.AnimationMixer(obj1);
    setupModelAnimations(mixer1, makeClips(), { clip: 0, scrub: 1.25 }); // 1.25 % 1 == 0.25
    mixer1.update(0);
    const obj2 = new THREE.Object3D();
    const mixer2 = new THREE.AnimationMixer(obj2);
    setupModelAnimations(mixer2, makeClips(), { clip: 0, scrub: 0.25 });
    mixer2.update(0);
    expect(obj1.position.x).toBeCloseTo(obj2.position.x, 5);
  });

  it("scrub pauses BOTH the primary and the blended clip together, at each clip's own wrapped time", () => {
    const obj = new THREE.Object3D();
    const mixer = new THREE.AnimationMixer(obj);
    const actions = setupModelAnimations(mixer, makeClips(), { clip: 0, blend: { clip: 1, weight: 0.5 }, scrub: 0.5 });
    expect(actions).toHaveLength(2);
    expect(actions.every((a) => a.paused)).toBe(true);
    mixer.update(0);
    // Up(0.5)=0.5, Down(0.5)=-0.5, 50/50 blend == 0.
    expect(obj.position.x).toBeCloseTo(0, 5);
    mixer.update(0.4);
    expect(obj.position.x).toBeCloseTo(0, 5); // still paused after further update() calls
  });
});
