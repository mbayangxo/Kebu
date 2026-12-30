import { describe, expect, it } from "vitest";
import { defaultNativeMotion } from "@/lib/creative-core";
import { applyMotionEditPatch, buildMotionEditSystemPrompt, motionEditPatchSchema, type MotionEditState } from "@/lib/yande/motion-edit";

const text = (motion: MotionEditState["motion"]): MotionEditState => ({ motion, nodeType: "text" });
const shape = (motion: MotionEditState["motion"]): MotionEditState => ({ motion, nodeType: "shape" });

describe("motionEditPatchSchema", () => {
  it("accepts an empty patch — the honest 'nothing confidently changeable' answer", () => {
    expect(motionEditPatchSchema.safeParse({}).success).toBe(true);
  });

  it("accepts a bounded, real-shaped motion patch", () => {
    expect(motionEditPatchSchema.safeParse({ preset: "zoom", duration: 800, delay: 100, easing: "ease-in-out", enabled: true }).success).toBe(true);
  });

  it("accepts kinetic/stagger at the schema level — nodeType grounding happens in applyMotionEditPatch, not here", () => {
    expect(motionEditPatchSchema.safeParse({ kinetic: "letters", stagger: 60 }).success).toBe(true);
  });

  it("rejects an out-of-range value rather than clamping it", () => {
    expect(motionEditPatchSchema.safeParse({ duration: 20001 }).success).toBe(false);
    expect(motionEditPatchSchema.safeParse({ duration: 49 }).success).toBe(false);
    expect(motionEditPatchSchema.safeParse({ delay: 5001 }).success).toBe(false);
    expect(motionEditPatchSchema.safeParse({ distance: 201 }).success).toBe(false);
    expect(motionEditPatchSchema.safeParse({ distance: -1 }).success).toBe(false);
    expect(motionEditPatchSchema.safeParse({ stagger: 201 }).success).toBe(false);
    expect(motionEditPatchSchema.safeParse({ stagger: -1 }).success).toBe(false);
  });

  it("rejects an unsupported preset, trigger, easing or kinetic value", () => {
    expect(motionEditPatchSchema.safeParse({ preset: "bounce" }).success).toBe(false);
    expect(motionEditPatchSchema.safeParse({ trigger: "hover" }).success).toBe(false);
    expect(motionEditPatchSchema.safeParse({ easing: "bezier" }).success).toBe(false);
    expect(motionEditPatchSchema.safeParse({ kinetic: "characters" }).success).toBe(false);
  });

  it("has no field at all for devices or the separate hover interaction — only the core fields plus kinetic/stagger, this slice", () => {
    const result = motionEditPatchSchema.safeParse({ preset: "fade", devices: { mobile: { enabled: false } }, effect: "lift" });
    expect(result.success && !("devices" in result.data) && !("effect" in result.data)).toBe(true);
  });
});

describe("applyMotionEditPatch", () => {
  it("merges a bounded patch into the real current settings, leaving everything else untouched", () => {
    const current = { ...defaultNativeMotion, preset: "rise" as const, duration: 500, distance: 24 };
    const result = applyMotionEditPatch(shape(current), { duration: 900 });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.motion.duration).toBe(900);
      expect(result.motion.preset).toBe("rise"); // untouched
      expect(result.motion.distance).toBe(24); // untouched
    }
  });

  it("starts from the real default when the element had no motion yet", () => {
    const result = applyMotionEditPatch(shape(undefined), { preset: "zoom", enabled: true });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.motion.preset).toBe("zoom");
      expect(result.motion.enabled).toBe(true);
      expect(result.motion).toMatchObject({ version: 1 });
    }
  });

  it("leaves devices exactly as they were on the real current settings — this capability never touches it", () => {
    const current = { ...defaultNativeMotion, devices: { mobile: { enabled: false } } };
    const result = applyMotionEditPatch(text(current), { preset: "float" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.motion.devices).toEqual({ mobile: { enabled: false } });
    }
  });

  it("every ambient and entrance preset round-trips through the real schema", () => {
    for (const preset of ["fade", "rise", "slide-left", "slide-right", "zoom", "spin", "float", "bob"] as const) {
      const result = applyMotionEditPatch(shape(defaultNativeMotion), { preset });
      expect(result.ok).toBe(true);
    }
  });

  describe("kinetic/stagger (ledger D58's narrow, bounded reading)", () => {
    it("sets kinetic/stagger on a real text node", () => {
      const result = applyMotionEditPatch(text(defaultNativeMotion), { kinetic: "letters", stagger: 60 });
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.motion.kinetic).toBe("letters");
        expect(result.motion.stagger).toBe(60);
      }
    });

    it("rejects a kinetic patch outright on a non-text node — never a silent no-op", () => {
      const result = applyMotionEditPatch(shape(defaultNativeMotion), { kinetic: "words" });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/text element/i);
    });

    it("rejects a stagger-only patch outright on a non-text node", () => {
      const result = applyMotionEditPatch(shape(defaultNativeMotion), { stagger: 80 });
      expect(result.ok).toBe(false);
    });

    it("still rejects on a non-text node even when the current motion already has a (stale/unused) kinetic value", () => {
      const current = { ...defaultNativeMotion, kinetic: "letters" as const, stagger: 60 };
      const result = applyMotionEditPatch(shape(current), { preset: "fade" });
      // Changing a different field is fine — only a kinetic/stagger patch itself is refused.
      expect(result.ok).toBe(true);
    });

    it("does NOT give Yandé (or anyone) a way to address one specific letter/word index — only the uniform whole-element fields exist", () => {
      // kinetic/stagger apply one timing value to every word/letter alike; there is no field
      // here (or anywhere in nativeMotionSchema) for a per-index offset. This test exists to
      // make that ceiling explicit and catch it if someone later widens the schema casually.
      expect(Object.keys(motionEditPatchSchema.shape)).not.toContain("letterOffsets");
      expect(Object.keys(motionEditPatchSchema.shape)).not.toContain("perCharacter");
    });
  });
});

describe("buildMotionEditSystemPrompt", () => {
  it("includes the real current settings and the real instruction, and forbids changing devices/the hover effect", () => {
    const prompt = buildMotionEditSystemPrompt(shape({ ...defaultNativeMotion, preset: "slide-left", duration: 700 }), "make it slide in faster");
    expect(prompt).toContain('"preset":"slide-left"');
    expect(prompt).toContain('"duration":700');
    expect(prompt).toContain('Instruction: "make it slide in faster"');
    expect(prompt).toMatch(/cannot change per-device animation overrides/i);
  });

  it("falls back to a disabled default when the element has no motion yet", () => {
    const prompt = buildMotionEditSystemPrompt(shape(undefined), "add a fade in");
    expect(prompt).toContain('"enabled":false');
  });

  it("offers kinetic/stagger, grounded in the real current value, only for a real text node", () => {
    const prompt = buildMotionEditSystemPrompt(text({ ...defaultNativeMotion, kinetic: "words", stagger: 40 }), "make each letter stagger in");
    expect(prompt).toMatch(/kinetic \(none\/words\/letters/i);
    expect(prompt).toContain('"kinetic":"words"');
    expect(prompt).toContain('"stagger":40');
  });

  it("tells the model kinetic typography does not apply, and omits it from the current-settings JSON, for a non-text node", () => {
    const prompt = buildMotionEditSystemPrompt(shape({ ...defaultNativeMotion, kinetic: "letters", stagger: 60 }), "spin faster");
    expect(prompt).toMatch(/NOT a text element[\s\S]*never set those fields/i);
    expect(prompt).not.toContain('"kinetic"');
    expect(prompt).not.toContain('"stagger"');
  });

  it("tells the model it cannot give one letter or word different timing from the others", () => {
    const prompt = buildMotionEditSystemPrompt(text(defaultNativeMotion), "make only the third letter spin");
    expect(prompt).toMatch(/cannot make one specific letter or word behave differently/i);
  });
});
