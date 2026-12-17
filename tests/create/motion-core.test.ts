/**
 * Consolidated motion core. Carries over every case from the former
 * tests/immersive-motion-core.test.ts (shared timing, partial keyframes, reduced
 * motion, bounds, easing) onto the surviving models, plus persisted-data parity.
 */
import { describe, expect, test } from "vitest";
import { clamp01, easeProgress, normalizeEasing, scrollProgress, videoTime } from "@/lib/create/motion-core";
import { pose, tracksSchema, type Frame } from "@/lib/create/scene-tracks";
import { interpolateKeyframes } from "@/lib/studio/keyframes";

const f = (at: number, p: Partial<Frame> = {}): Frame => ({ at, x: 50, y: 50, rotation: 0, scale: 1, opacity: 100, ease: "linear", ...p });

describe("shared scroll and video timing", () => {
  test("clamps scroll and video time", () => {
    expect(scrollProgress(300, 100, 200)).toBe(1);
    expect(scrollProgress(150, 100, 200)).toBe(0.5);
    expect(scrollProgress(-50, 100, 200)).toBe(0);
    expect(videoTime(0.5, 8)).toBe(4);
    expect(videoTime(2, 8)).toBe(8);
  });
  test("handles invalid ranges and durations", () => {
    expect(scrollProgress(5, 10, 10)).toBe(0);
    expect(scrollProgress(5, 20, 10)).toBe(0);
    expect(scrollProgress(Number.NaN, 0, 1)).toBe(0);
    expect(videoTime(0.5, Number.NaN)).toBe(0);
    expect(videoTime(0.5, -3)).toBe(0);
    expect(clamp01(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe("layer poses", () => {
  test("interpolates independent layer properties", () => {
    const p = pose([f(0, { x: 0, opacity: 100 }), f(100, { x: 100, opacity: 0 })], 50);
    expect(p.x).toBe(50);
    expect(p.opacity).toBe(50);
    expect(p.y).toBe(50);
  });
  test("retains properties omitted by later keyframes", () => {
    const partial = [f(0, { x: 20, scale: 2 }), { at: 100, rotation: 90 } as Frame];
    const p = pose(partial, 50);
    expect(p).toMatchObject({ x: 20, scale: 2, rotation: 45 });
    expect(pose(partial, 100)).toMatchObject({ x: 20, scale: 2, rotation: 90, ease: "linear" });
  });
  test("non-finite saved values inherit instead of producing NaN", () => {
    const p = pose([f(0, { x: 10 }), f(100, { x: Number.NaN, y: 90 })], 50);
    expect(p.x).toBe(10);
    expect(p.y).toBe(70);
  });
  test("reduced motion shows the final composition with links in place", () => {
    const frames = [f(0, { x: 0, opacity: 0 }), f(100, { x: 80, opacity: 100 })];
    expect(pose(frames, 10, true)).toMatchObject({ x: 80, opacity: 100 });
    expect(pose([], 10, true).opacity).toBe(100);
  });
  test("handles empty tracks and out-of-range progress", () => {
    expect(pose([], 40)).toMatchObject({ x: 50, y: 50, scale: 1, rotation: 0, opacity: 100 });
    expect(pose([f(0, { x: 1 }), f(100, { x: 9 })], -20).x).toBe(1);
    expect(pose([f(0, { x: 1 }), f(100, { x: 9 })], 400).x).toBe(9);
  });
});

describe("easing semantics", () => {
  test("persisted scene easing names keep their curves", () => {
    expect(easeProgress(0.5, "linear")).toBe(0.5);
    expect(easeProgress(0.5, "smooth")).toBe(0.5);
    expect(easeProgress(0.25, "smooth")).toBeCloseTo(0.15625);
    expect(easeProgress(0.5, "in")).toBe(0.25);
    expect(easeProgress(0.5, "out")).toBe(0.75);
    expect(easeProgress(0.99, "hold")).toBe(0);
    expect(easeProgress(1, "hold")).toBe(1);
  });
  test("former immersive-core names map to the same curves", () => {
    expect(easeProgress(0.5, "ease-in")).toBe(0.25);
    expect(easeProgress(0.5, "ease-out")).toBe(0.75);
    expect(easeProgress(0.25, "ease-in-out")).toBeCloseTo(easeProgress(0.25, "smooth"));
  });
  test("Studio's ease_in_out keeps its quadratic curve (not smoothstep)", () => {
    expect(normalizeEasing("ease_in_out")).toBe("in-out-quad");
    expect(easeProgress(0.25, "ease_in_out")).toBeCloseTo(0.125);
    expect(easeProgress(0.75, "ease_in_out")).toBeCloseTo(0.875);
    const keyframes = [
      { id: "k1", clipId: "c", property: "x" as const, timeMs: 0, value: 0, easing: "linear" },
      { id: "k2", clipId: "c", property: "x" as const, timeMs: 1000, value: 100, easing: "ease_in_out" },
    ];
    expect(interpolateKeyframes(keyframes as never, "c", "x", 250, 0)).toBeCloseTo(12.5);
  });
  test("unknown names fall back to linear and t is clamped", () => {
    expect(easeProgress(0.3, "bounce")).toBe(0.3);
    expect(easeProgress(4, "in")).toBe(1);
    expect(easeProgress(Number.NaN, "out")).toBe(0);
  });
});

test("saved scene tracks round-trip and sample identically after consolidation", () => {
  // Shape the Builder and Build It For Me persist today.
  const saved = JSON.parse(JSON.stringify([{ kind: "image", label: "May", url: "/may.png", frames: [
    { at: 0, x: 42, y: 45, scale: 0.8, rotation: -6, opacity: 70, ease: "smooth" },
    { at: 100, x: 50, y: 34, scale: 1, rotation: 0, opacity: 100, ease: "linear" },
  ] }]));
  const tracks = tracksSchema.parse(saved);
  expect(tracks).toEqual(saved);
  const mid = pose(tracks[0].frames, 50);
  expect(mid.x).toBeCloseTo(46);
  expect(mid.y).toBeCloseTo(39.5);
  expect(mid.opacity).toBeCloseTo(85);
  const quarter = pose(tracks[0].frames, 25);
  expect(quarter.x).toBeCloseTo(42 + 8 * 0.15625);
});
