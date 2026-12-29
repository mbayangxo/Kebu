import { describe, expect, it } from "vitest";
import { applyBrandBrainSelectPatch, buildBrandBrainSelectSystemPrompt, brandBrainSelectPatchSchema, type BrandBrainSelectState } from "@/lib/yande/brand-brain-select";

const state: BrandBrainSelectState = {
  profiles: [
    { id: "profile-1", name: "Main brand" },
    { id: "profile-2", name: "Holiday campaign" },
  ],
  chosenId: null,
};

describe("brandBrainSelectPatchSchema", () => {
  it("accepts an empty patch — the honest 'nothing confidently chosen' answer", () => {
    expect(brandBrainSelectPatchSchema.safeParse({}).success).toBe(true);
  });

  it("accepts a bounded, real-shaped selection patch", () => {
    expect(brandBrainSelectPatchSchema.safeParse({ profileId: "profile-1" }).success).toBe(true);
  });

  it("rejects an empty or oversized profileId", () => {
    expect(brandBrainSelectPatchSchema.safeParse({ profileId: "" }).success).toBe(false);
    expect(brandBrainSelectPatchSchema.safeParse({ profileId: "x".repeat(101) }).success).toBe(false);
  });
});

describe("applyBrandBrainSelectPatch", () => {
  it("no-ops cleanly on an empty patch, leaving chosenId null", () => {
    expect(applyBrandBrainSelectPatch(state, {})).toEqual({ ok: true, state });
  });

  it("records a real, listed profileId as the chosen one", () => {
    const result = applyBrandBrainSelectPatch(state, { profileId: "profile-2" });
    expect(result).toEqual({ ok: true, state: { ...state, chosenId: "profile-2" } });
  });

  it("the hallucinated-reference guard: rejects a profileId that isn't among the real list it was given", () => {
    const result = applyBrandBrainSelectPatch(state, { profileId: "profile-does-not-exist" });
    expect(result).toEqual({ ok: false, error: "Yandé tried to apply a profile that isn't among your real saved Brand Brain profiles." });
  });

  it("never authors or edits a profile's own values — the function only ever records an id", () => {
    const result = applyBrandBrainSelectPatch(state, { profileId: "profile-1" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.state.profiles).toEqual(state.profiles); // untouched
  });
});

describe("buildBrandBrainSelectSystemPrompt", () => {
  it("includes the real saved profiles list and the real instruction, and forbids inventing an id", () => {
    const prompt = buildBrandBrainSelectSystemPrompt(state, "apply the main brand profile");
    expect(prompt).toContain('"id":"profile-1"');
    expect(prompt).toContain('"name":"Main brand"');
    expect(prompt).toContain('Instruction: "apply the main brand profile"');
    expect(prompt).toMatch(/never invent an id/i);
  });
});
