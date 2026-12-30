import { describe, expect, it } from "vitest";
import { defaultNativeMotion } from "@/lib/creative-core";
import { applyMotionEditPatch, buildMotionEditSystemPrompt, motionEditPatchSchema } from "@/lib/yande/motion-edit";

describe("motionEditPatchSchema", () => {
  it("accepts an empty patch — the honest 'nothing confidently changeable' answer", () => {
    expect(motionEditPatchSchema.safeParse({}).success).toBe(true);
  });

  it("accepts a bounded, real-shaped motion patch", () => {
    expect(motionEditPatchSchema.safeParse({ preset: "zoom", duration: 800, delay: 100, easing: "ease-in-out", enabled: true }).success).toBe(true);
  });

  it("rejects an out-of-range value rather than clamping it", () => {
    expect(motionEditPatchSchema.safeParse({ duration: 20001 }).success).toBe(false);
    expect(motionEditPatchSchema.safeParse({ duration: 49 }).success).toBe(false);
    expect(motionEditPatchSchema.safeParse({ delay: 5001 }).success).toBe(false);
    expect(motionEditPatchSchema.safeParse({ distance: 201 }).success).toBe(false);
    expect(motionEditPatchSchema.safeParse({ distance: -1 }).success).toBe(false);
  });

  it("rejects an unsupported preset, trigger or easing value", () => {
    expect(motionEditPatchSchema.safeParse({ preset: "bounce" }).success).toBe(false);
    expect(motionEditPatchSchema.safeParse({ trigger: "hover" }).success).toBe(false);
    expect(motionEditPatchSchema.safeParse({ easing: "bezier" }).success).toBe(false);
  });

  it("has no field at all for devices, kinetic/stagger, or the separate hover interaction — only the core fields, this first slice", () => {
    const result = motionEditPatchSchema.safeParse({ preset: "fade", devices: { mobile: { enabled: false } }, kinetic: "words", stagger: 40, effect: "lift" });
    expect(result.success && !("devices" in result.data) && !("kinetic" in result.data) && !("stagger" in result.data) && !("effect" in result.data)).toBe(true);
  });
});

describe("applyMotionEditPatch", () => {
  it("merges a bounded patch into the real current settings, leaving everything else untouched", () => {
    const current = { ...defaultNativeMotion, preset: "rise" as const, duration: 500, distance: 24 };
    const result = applyMotionEditPatch(current, { duration: 900 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.motion.duration).toBe(900);
      expect(result.motion.preset).toBe("rise"); // untouched
      expect(result.motion.distance).toBe(24); // untouched
    }
  });

  it("starts from the real default when the element had no motion yet", () => {
    const result = applyMotionEditPatch(undefined, { preset: "zoom", enabled: true });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.motion.preset).toBe("zoom");
      expect(result.motion.enabled).toBe(true);
      expect(result.motion).toMatchObject({ version: 1 });
    }
  });

  it("leaves devices/kinetic/stagger exactly as they were on the real current settings — this capability never touches them", () => {
    const current = { ...defaultNativeMotion, devices: { mobile: { enabled: false } }, kinetic: "letters" as const, stagger: 60 };
    const result = applyMotionEditPatch(current, { preset: "float" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.motion.devices).toEqual({ mobile: { enabled: false } });
      expect(result.motion.kinetic).toBe("letters");
      expect(result.motion.stagger).toBe(60);
    }
  });

  it("every ambient and entrance preset round-trips through the real schema", () => {
    for (const preset of ["fade", "rise", "slide-left", "slide-right", "zoom", "spin", "float", "bob"] as const) {
      const result = applyMotionEditPatch(defaultNativeMotion, { preset });
      expect(result.ok).toBe(true);
    }
  });
});

describe("buildMotionEditSystemPrompt", () => {
  it("includes the real current settings and the real instruction, and forbids changing devices/kinetic/the hover effect", () => {
    const prompt = buildMotionEditSystemPrompt({ ...defaultNativeMotion, preset: "slide-left", duration: 700 }, "make it slide in faster");
    expect(prompt).toContain('"preset":"slide-left"');
    expect(prompt).toContain('"duration":700');
    expect(prompt).toContain('Instruction: "make it slide in faster"');
    expect(prompt).toMatch(/cannot change per-device animation overrides, kinetic typography/i);
  });

  it("falls back to a disabled default when the element has no motion yet", () => {
    const prompt = buildMotionEditSystemPrompt(undefined, "add a fade in");
    expect(prompt).toContain('"enabled":false');
  });
});
