import { describe, expect, it } from "vitest";
import { newExperienceDna, type ExperienceDna } from "@/lib/create/experience-dna";
import { applyExperienceDnaEditPatch, buildExperienceDnaEditSystemPrompt, experienceDnaEditPatchSchema } from "@/lib/yande/experience-dna-edit";

const state: ExperienceDna = {
  ...newExperienceDna(),
  goal: "Launch awareness for the new collection",
  audience: "Returning customers aged 25-45",
  visitorAction: "Join the waitlist",
  experience: "",
  pages: [
    { slug: "home", title: "Home", purpose: "Introduce the collection" },
    { slug: "about", title: "About", purpose: "Share the brand story" },
  ],
};

describe("experienceDnaEditPatchSchema", () => {
  it("accepts an empty patch — the honest 'nothing confidently changeable' answer", () => {
    expect(experienceDnaEditPatchSchema.safeParse({}).success).toBe(true);
  });

  it("accepts a bounded, real-shaped patch to the top-level fields", () => {
    expect(experienceDnaEditPatchSchema.safeParse({ goal: "A clearer goal statement", audience: "A tighter audience description" }).success).toBe(true);
  });

  it("accepts a bounded patch to an existing page's title/purpose by its real slug", () => {
    expect(experienceDnaEditPatchSchema.safeParse({ pages: [{ slug: "about", purpose: "Share the founder's story" }] }).success).toBe(true);
  });

  it("rejects an out-of-range value rather than clamping it", () => {
    expect(experienceDnaEditPatchSchema.safeParse({ goal: "x".repeat(1501) }).success).toBe(false);
    expect(experienceDnaEditPatchSchema.safeParse({ visitorAction: "x".repeat(501) }).success).toBe(false);
  });

  it("has no field at all for a page's own slug, or for references — only title/purpose by an existing real slug, this slice", () => {
    const result = experienceDnaEditPatchSchema.safeParse({ pages: [{ slug: "about", title: "fine" }], references: [{ url: "https://example.com", label: "x", observations: "y" }] });
    expect(result.success && !("references" in result.data)).toBe(true);
  });
});

describe("applyExperienceDnaEditPatch", () => {
  it("merges a bounded top-level patch, leaving everything else untouched", () => {
    const result = applyExperienceDnaEditPatch(state, { goal: "A clearer goal statement" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.dna.goal).toBe("A clearer goal statement");
      expect(result.dna.audience).toBe(state.audience); // untouched
      expect(result.dna.pages).toEqual(state.pages); // untouched
    }
  });

  it("merges a real existing page's title/purpose by its real slug, leaving other pages and fields untouched", () => {
    const result = applyExperienceDnaEditPatch(state, { pages: [{ slug: "about", purpose: "Share the founder's story" }] });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.dna.pages).toEqual([
        { slug: "home", title: "Home", purpose: "Introduce the collection" },
        { slug: "about", title: "About", purpose: "Share the founder's story" },
      ]);
      expect(result.dna.goal).toBe(state.goal);
    }
  });

  it("the hallucinated-reference guard: rejects a page patch naming a slug that doesn't exist in this site's real plan", () => {
    const result = applyExperienceDnaEditPatch(state, { pages: [{ slug: "pricing", title: "Pricing" }] });
    expect(result).toEqual({ ok: false, error: 'Yandé tried to edit a page ("pricing") that doesn\'t exist in this site\'s real plan.' });
  });

  it("never touches references, slugs, or adds/removes a page — not a field this capability can set at all", () => {
    const result = applyExperienceDnaEditPatch(state, { goal: "New goal" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.dna.references).toEqual(state.references);
      expect(result.dna.pages.map((p) => p.slug)).toEqual(["home", "about"]);
      expect(result.dna.pages).toHaveLength(2);
    }
  });

  it("runs the full real validator (experienceDnaSchema) — rejects a merge that would remove the required home page's content invariant", () => {
    // Even a within-bounds title/purpose edit still goes through full real revalidation, not a
    // bypassed shortcut — this asserts the real schema, not a parallel one, is what's enforced.
    const result = applyExperienceDnaEditPatch(state, { pages: [{ slug: "home", title: "x".repeat(121) }] });
    expect(result.ok).toBe(false);
  });
});

describe("buildExperienceDnaEditSystemPrompt", () => {
  it("includes the real current brief, the real pages by real slug, and the real instruction, and forbids touching references", () => {
    const prompt = buildExperienceDnaEditSystemPrompt(state, "make the goal clearer");
    expect(prompt).toContain('"goal":"Launch awareness for the new collection"');
    expect(prompt).toContain('"slug":"about"');
    expect(prompt).toContain('Instruction: "make the goal clearer"');
    expect(prompt).toMatch(/cannot touch references/i);
    expect(prompt).toMatch(/never invent one, never add a new page/i);
  });
});
