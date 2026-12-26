import { describe, expect, it } from "vitest";
import { mediaGallery } from "@/lib/create/immersive-space";
import {
  immersiveSpaceEditPatchSchema,
  buildImmersiveSpaceEditSystemPrompt,
  applyImmersiveSpaceEditPatch,
} from "@/lib/yande/immersive-space-edit";

describe("immersiveSpaceEditPatchSchema", () => {
  it("accepts an empty patch — the honest 'nothing confidently changeable' answer", () => {
    expect(immersiveSpaceEditPatchSchema.safeParse({}).success).toBe(true);
  });

  it("accepts a bounded, real-shaped patch", () => {
    const result = immersiveSpaceEditPatchSchema.safeParse({
      time: "night",
      lighting: { interior: 2.4, exposure: 1.1 },
      materials: { floor: { color: "#2a2a2a", pattern: "carpet" } },
    });
    expect(result.success).toBe(true);
  });

  it("rejects a time value outside the real enum", () => {
    expect(immersiveSpaceEditPatchSchema.safeParse({ time: "midnight" }).success).toBe(false);
  });

  it("rejects lighting values outside their real bounded ranges", () => {
    expect(immersiveSpaceEditPatchSchema.safeParse({ lighting: { interior: 5 } }).success).toBe(false);
    expect(immersiveSpaceEditPatchSchema.safeParse({ lighting: { exposure: 0 } }).success).toBe(false);
    expect(immersiveSpaceEditPatchSchema.safeParse({ lighting: { sunElevation: 2 } }).success).toBe(false);
  });

  it("strips a material key that isn't one of the real 8 keys — same stripped-not-rejected behavior as any other unknown key on a plain z.object()", () => {
    const result = immersiveSpaceEditPatchSchema.safeParse({ materials: { carpet: { color: "#000000" } } });
    expect(result.success && !("carpet" in (result.data.materials ?? {}))).toBe(true);
  });

  it("rejects a malformed hex color and an out-of-range roughness/metalness", () => {
    expect(immersiveSpaceEditPatchSchema.safeParse({ materials: { floor: { color: "blue" } } }).success).toBe(false);
    expect(immersiveSpaceEditPatchSchema.safeParse({ materials: { floor: { roughness: 1.5 } } }).success).toBe(false);
  });

  it("has no field at all for shell, layout, objects or stills — those stay visual-editor-only for this first slice", () => {
    const result = immersiveSpaceEditPatchSchema.safeParse({ shell: { length: 20 }, objects: [] });
    // Unknown keys are stripped by a plain z.object(), not rejected — the real guarantee is
    // that the *parsed output* never carries them through to applyPatch at all.
    expect(result.success && !("shell" in result.data) && !("objects" in result.data)).toBe(true);
  });
});

describe("buildImmersiveSpaceEditSystemPrompt", () => {
  it("includes the real current time/lighting/materials and the real instruction", () => {
    const space = mediaGallery();
    const prompt = buildImmersiveSpaceEditSystemPrompt(space, "make it feel warmer and switch to sunset");
    expect(prompt).toContain(`"time":"${space.time}"`);
    expect(prompt).toContain('Instruction: "make it feel warmer and switch to sunset"');
    expect(prompt).toMatch(/day\/sunset\/night/);
    for (const key of Object.keys(space.materials)) expect(prompt).toContain(key);
  });

  it("names every real material key so Yandé never has to invent one", () => {
    const prompt = buildImmersiveSpaceEditSystemPrompt(mediaGallery(), "darken the wood");
    expect(prompt).toContain("shell, trim, floor, upholstery, accent, wood, metal, light");
  });
});

describe("applyImmersiveSpaceEditPatch", () => {
  it("merges time and lighting fields into the current real space", () => {
    const space = mediaGallery();
    const result = applyImmersiveSpaceEditPatch(space, { time: "night", lighting: { interior: 2.5 } });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.space.time).toBe("night");
      expect(result.space.lighting.interior).toBe(2.5);
      // Everything else about lighting is left exactly as it was — a partial lighting patch
      // never clears the fields it didn't mention.
      expect(result.space.lighting.exposure).toBe(space.lighting.exposure);
    }
  });

  it("merges a partial material patch without clobbering that material's other real fields", () => {
    const space = mediaGallery();
    const floorBefore = space.materials.floor!;
    const result = applyImmersiveSpaceEditPatch(space, { materials: { floor: { pattern: "terrazzo" } } });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.space.materials.floor).toEqual({ ...floorBefore, pattern: "terrazzo" });
    }
  });

  it("leaves every other material untouched when only one material key is patched", () => {
    const space = mediaGallery();
    const result = applyImmersiveSpaceEditPatch(space, { materials: { floor: { color: "#111111" } } });
    expect(result.ok).toBe(true);
    if (result.ok) {
      for (const key of Object.keys(space.materials) as (keyof typeof space.materials)[]) {
        if (key === "floor") continue;
        expect(result.space.materials[key]).toEqual(space.materials[key]);
      }
    }
  });

  it("leaves every non-patched field (shell, layout, objects, stops) exactly as it was — this capability never touches them", () => {
    const space = mediaGallery();
    const result = applyImmersiveSpaceEditPatch(space, { time: "sunset" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.space.shell).toEqual(space.shell);
      expect(result.space.layout).toEqual(space.layout);
      expect(result.space.objects).toEqual(space.objects);
      expect(result.space.stops).toEqual(space.stops);
    }
  });

  it("is the honest no-op when the patch is empty", () => {
    const space = mediaGallery();
    expect(applyImmersiveSpaceEditPatch(space, {})).toEqual({ ok: true, space });
  });

  it("runs the full real validator (parseImmersiveSpace), not just the bare schema — rejects a merge that would leave materials incomplete", () => {
    // The generic section-save boundary only checks `space: z.unknown()` (see the module's own
    // doc comment) — this capability's applyPatch is the one real server-side strict validator,
    // so it must use parseImmersiveSpace's fuller check, not immersiveSpaceSchema.safeParse
    // alone. A materials record missing one of the 8 real keys is exactly the kind of thing
    // parseImmersiveSpace catches that the bare schema's `z.record(...)` (no completeness
    // requirement) would not.
    const space = mediaGallery();
    const incomplete = { ...space, materials: Object.fromEntries(Object.entries(space.materials).slice(1)) } as typeof space;
    const result = applyImmersiveSpaceEditPatch(incomplete, {});
    expect(result).toEqual({ ok: false, error: "That change would be an invalid 3D space setting." });
  });
});
