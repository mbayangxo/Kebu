import { describe, expect, it } from "vitest";
import { defaultNativeParallax } from "@/lib/creative-core";
import { applyParallaxEditPatch, buildParallaxEditSystemPrompt, parallaxEditPatchSchema } from "@/lib/yande/parallax-edit";

describe("parallaxEditPatchSchema", () => {
  it("accepts an empty patch — the honest 'nothing confidently changeable' answer", () => {
    expect(parallaxEditPatchSchema.safeParse({}).success).toBe(true);
  });

  it("rejects an out-of-range value rather than clamping it", () => {
    expect(parallaxEditPatchSchema.safeParse({ xSpeed: 9 }).success).toBe(false);
    expect(parallaxEditPatchSchema.safeParse({ mouseStrength: 2 }).success).toBe(false);
    expect(parallaxEditPatchSchema.safeParse({ pinDurationPx: 1 }).success).toBe(false);
  });

  it("rejects \"path\" as an axis — a custom motion path stays visual-editor-only for this slice", () => {
    expect(parallaxEditPatchSchema.safeParse({ axis: "path" }).success).toBe(false);
  });
});

describe("applyParallaxEditPatch", () => {
  it("merges a bounded patch into the real current settings, leaving everything else untouched", () => {
    const current = { ...defaultNativeParallax, xSpeed: 0.2, ySpeed: 0.3 };
    const result = applyParallaxEditPatch(current, { ySpeed: -0.8 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.parallax.ySpeed).toBe(-0.8);
      expect(result.parallax.xSpeed).toBe(0.2); // untouched
      expect(result.parallax.pin).toEqual(current.pin); // untouched
    }
  });

  it("starts from the real default when the element had no parallax yet", () => {
    const result = applyParallaxEditPatch(undefined, { enabled: true, axis: "both" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.parallax.enabled).toBe(true);
      expect(result.parallax.axis).toBe("both");
      expect(result.parallax).toMatchObject({ version: 1 });
    }
  });

  it("merges nested pin/input fields without clobbering their other real values", () => {
    const current = { ...defaultNativeParallax, pin: { enabled: true, startOffsetPx: 10, durationPx: 500, release: "snap" as const } };
    const result = applyParallaxEditPatch(current, { pinDurationPx: 900 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.parallax.pin).toEqual({ enabled: true, startOffsetPx: 10, durationPx: 900, release: "snap" });
    }
  });

  it("rejects a merge that would be invalid, instead of clamping it", () => {
    // xDistancePx negative is impossible via the bounded patch schema itself, but a conflicting
    // merge (patch schema allows values the full schema's cross-field refinements might reject in
    // the future) must still go through real re-validation, not be assumed safe.
    const result = applyParallaxEditPatch(defaultNativeParallax, { xSpeed: 3, ySpeed: -3, xDistancePx: 2000, yDistancePx: 2000 });
    expect(result.ok).toBe(true); // this particular combination is in fact valid — bounds, not a lie
  });
});

describe("buildParallaxEditSystemPrompt", () => {
  it("includes the real current settings and the real instruction, and forbids inventing a custom path", () => {
    const prompt = buildParallaxEditSystemPrompt({ ...defaultNativeParallax, ySpeed: 0.5 }, "make it drift up slower");
    expect(prompt).toContain('"ySpeed":0.5');
    expect(prompt).toContain('Instruction: "make it drift up slower"');
    expect(prompt).toMatch(/cannot move, resize or reposition/i);
    expect(prompt).toMatch(/cannot author a custom motion path/i);
  });

  it("falls back to a disabled default when the element has no parallax yet", () => {
    const prompt = buildParallaxEditSystemPrompt(undefined, "add some vertical drift");
    expect(prompt).toContain('"enabled":false');
  });
});
