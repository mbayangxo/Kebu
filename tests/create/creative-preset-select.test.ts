import { describe, expect, it } from "vitest";
import { applyPresetSelectPatch, buildPresetSelectSystemPrompt, presetSelectPatchSchema, type PresetSelectState } from "@/lib/yande/creative-preset-select";

const state: PresetSelectState = {
  presets: [
    { id: "preset-1", name: "Drift and lift", sourceType: "image" },
    { id: "preset-2", name: "Quiet fade", sourceType: "text" },
  ],
  chosenId: null,
};

describe("presetSelectPatchSchema", () => {
  it("accepts an empty patch — the honest 'nothing confidently chosen' answer", () => {
    expect(presetSelectPatchSchema.safeParse({}).success).toBe(true);
  });

  it("accepts a bounded, real-shaped selection patch", () => {
    expect(presetSelectPatchSchema.safeParse({ presetId: "preset-1" }).success).toBe(true);
  });

  it("rejects an empty or oversized presetId", () => {
    expect(presetSelectPatchSchema.safeParse({ presetId: "" }).success).toBe(false);
    expect(presetSelectPatchSchema.safeParse({ presetId: "x".repeat(101) }).success).toBe(false);
  });
});

describe("applyPresetSelectPatch", () => {
  it("no-ops cleanly on an empty patch, leaving chosenId null", () => {
    expect(applyPresetSelectPatch(state, {})).toEqual({ ok: true, state });
  });

  it("records a real, listed presetId as the chosen one", () => {
    const result = applyPresetSelectPatch(state, { presetId: "preset-2" });
    expect(result).toEqual({ ok: true, state: { ...state, chosenId: "preset-2" } });
  });

  it("the hallucinated-reference guard: rejects a presetId that isn't among the real list it was given", () => {
    const result = applyPresetSelectPatch(state, { presetId: "preset-does-not-exist" });
    expect(result).toEqual({ ok: false, error: "Yandé tried to apply a preset that isn't among your real saved presets." });
  });

  it("never authors or edits a preset's own values — the function only ever records an id, never a payload", () => {
    const result = applyPresetSelectPatch(state, { presetId: "preset-1" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.state.presets).toEqual(state.presets); // untouched
  });
});

describe("buildPresetSelectSystemPrompt", () => {
  it("includes the real saved presets list and the real instruction, and forbids inventing an id", () => {
    const prompt = buildPresetSelectSystemPrompt(state, "apply drift and lift");
    expect(prompt).toContain('"id":"preset-1"');
    expect(prompt).toContain('"name":"Drift and lift"');
    expect(prompt).toContain('Instruction: "apply drift and lift"');
    expect(prompt).toMatch(/never invent an id/i);
  });
});
