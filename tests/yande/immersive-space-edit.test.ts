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

  it("has no field at all for shell or stills — those stay visual-editor-only for every slice", () => {
    const result = immersiveSpaceEditPatchSchema.safeParse({ shell: { length: 20 }, stills: {} });
    // Unknown keys are stripped by a plain z.object(), not rejected — the real guarantee is
    // that the *parsed output* never carries them through to applyPatch at all.
    expect(result.success && !("shell" in result.data) && !("stills" in result.data)).toBe(true);
  });

  it("accepts a bounded layout patch for either real kind, requiring kind to be stated", () => {
    expect(immersiveSpaceEditPatchSchema.safeParse({ layout: { kind: "aircraft", rows: 6, facing: "forward" } }).success).toBe(true);
    expect(immersiveSpaceEditPatchSchema.safeParse({ layout: { kind: "room", tableRows: 3 } }).success).toBe(true);
    expect(immersiveSpaceEditPatchSchema.safeParse({ layout: { rows: 6 } }).success).toBe(false); // kind is required
  });

  it("rejects layout fields outside their real bounded ranges", () => {
    expect(immersiveSpaceEditPatchSchema.safeParse({ layout: { kind: "aircraft", rows: 12 } }).success).toBe(false);
    expect(immersiveSpaceEditPatchSchema.safeParse({ layout: { kind: "room", tableRows: 10 } }).success).toBe(false);
  });

  it("strips a layout field that doesn't belong to the stated kind — the real cross-kind-field mixup check happens in applyPatch, not here", () => {
    const result = immersiveSpaceEditPatchSchema.safeParse({ layout: { kind: "aircraft", tableRows: 2 } });
    expect(result.success && result.data.layout?.kind === "aircraft" && !("tableRows" in result.data.layout)).toBe(true);
  });

  it("accepts a bounded per-object patch and rejects a malformed id or out-of-enum material", () => {
    expect(immersiveSpaceEditPatchSchema.safeParse({ objects: [{ id: "bench", material: "wood", label: "Oak bench" }] }).success).toBe(true);
    expect(immersiveSpaceEditPatchSchema.safeParse({ objects: [{ id: "bad id with spaces", material: "wood" }] }).success).toBe(false);
    expect(immersiveSpaceEditPatchSchema.safeParse({ objects: [{ id: "bench", material: "chrome" }] }).success).toBe(false);
  });

  it("has no field for an object's position, rotation, size, type, animation or model data — only material/label", () => {
    const result = immersiveSpaceEditPatchSchema.safeParse({ objects: [{ id: "bench", position: [0, 0, 0], type: "sofa" }] });
    expect(result.success && !("position" in (result.data.objects?.[0] ?? {})) && !("type" in (result.data.objects?.[0] ?? {}))).toBe(true);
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

  it("names this space's real current layout kind and only that kind's real bounded fields", () => {
    const space = mediaGallery(); // real layout.kind === "room"
    const prompt = buildImmersiveSpaceEditSystemPrompt(space, "add two more rows of tables");
    expect(prompt).toContain('layout is "room"');
    expect(prompt).toContain("tableRows (0-6)");
    expect(prompt).not.toContain("rowPitch"); // the OTHER kind's fields never appear
    expect(prompt).toContain("cannot switch to the other layout kind");
  });

  it("lists this space's real existing objects (id/type/material/label) so Yandé never invents one", () => {
    const space = mediaGallery();
    const prompt = buildImmersiveSpaceEditSystemPrompt(space, "retexture the bench");
    expect(prompt).toContain('"id":"bench"');
    expect(prompt).toContain('"type":"sofa"');
    expect(prompt).toContain('"id":"art-left"');
    expect(prompt).toContain('"material":"wood"');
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

  it("merges a bounded layout patch into the current same-kind layout", () => {
    const space = mediaGallery(); // real layout.kind === "room"
    const result = applyImmersiveSpaceEditPatch(space, { layout: { kind: "room", tableRows: 2, tableCols: 3 } });
    expect(result.ok).toBe(true);
    if (result.ok && result.space.layout.kind === "room") {
      expect(result.space.layout.tableRows).toBe(2);
      expect(result.space.layout.tableCols).toBe(3);
      // Untouched room fields stay exactly as they were.
      expect(result.space.layout.pendants).toBe(space.layout.kind === "room" ? space.layout.pendants : undefined);
    }
  });

  it("rejects switching the layout's kind — a structural change this capability does not attempt", () => {
    const space = mediaGallery(); // real layout.kind === "room"
    const result = applyImmersiveSpaceEditPatch(space, { layout: { kind: "aircraft", rows: 4 } });
    expect(result).toEqual({ ok: false, error: 'This space\'s layout is "room" — it cannot be switched to "aircraft".' });
  });

  it("re-skins a real existing object's material and label without touching its position, type or anything else", () => {
    const space = mediaGallery();
    const bench = space.objects.find((o) => o.id === "bench")!;
    const result = applyImmersiveSpaceEditPatch(space, { objects: [{ id: "bench", material: "wood", label: "Oak bench" }] });
    expect(result.ok).toBe(true);
    if (result.ok) {
      const updated = result.space.objects.find((o) => o.id === "bench")!;
      expect(updated.material).toBe("wood");
      expect(updated.label).toBe("Oak bench");
      expect(updated.position).toEqual(bench.position);
      expect(updated.type).toBe(bench.type);
      expect(updated.rotationY).toBe(bench.rotationY);
    }
  });

  it("leaves every other object untouched when only one object is patched", () => {
    const space = mediaGallery();
    const result = applyImmersiveSpaceEditPatch(space, { objects: [{ id: "bench", material: "wood" }] });
    expect(result.ok).toBe(true);
    if (result.ok) {
      for (const original of space.objects) {
        if (original.id === "bench") continue;
        expect(result.space.objects.find((o) => o.id === original.id)).toEqual(original);
      }
    }
  });

  it("rejects a hallucinated object id — a check the native schema alone cannot perform", () => {
    const space = mediaGallery();
    const result = applyImmersiveSpaceEditPatch(space, { objects: [{ id: "a-sofa-that-does-not-exist", material: "wood" }] });
    expect(result).toEqual({ ok: false, error: 'Object "a-sofa-that-does-not-exist" does not exist in this space.' });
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
