import { describe, expect, it } from "vitest";
import { generateDistinctAdConcepts } from "@/lib/studio/ad-concepts-generate";
import { canvasDocumentSchema } from "@/lib/studio/canvas-document";

const colors = { background: "#0F0D33", accent: "#E05A2B", text: "#FFFFFF" };

describe("generateDistinctAdConcepts (no AI key configured in test env — honest fallback path)", () => {
  it("returns N concepts with N distinct archetypes and distinct copy tone, usedAi=false, fallback=true", async () => {
    const result = await generateDistinctAdConcepts({
      prompt: "Cold-pressed baobab oil for glowing skin",
      businessName: "Baobab Glow",
      format: "static",
      platform: "instagram_feed",
      colors,
      conceptCount: 4,
      seed: "fixed-seed-1",
    });
    expect(result.usedAi).toBe(false);
    expect(result.fallback).toBe(true);
    expect(result.concepts).toHaveLength(4);
    const archetypes = result.concepts.map((c) => c.spec.archetype);
    expect(new Set(archetypes).size).toBe(4);
    for (const c of result.concepts) {
      expect(canvasDocumentSchema.safeParse(c.canvas).success).toBe(true);
    }
    // Different archetypes' fallback copy genuinely differ from each other, not just the
    // archetype label — e.g. quote_overlay is wrapped in quotes, bold_split is upper-cased.
    const quote = result.concepts.find((c) => c.spec.archetype === "quote_overlay");
    const split = result.concepts.find((c) => c.spec.archetype === "bold_split");
    if (quote) expect(quote.spec.copy.headline.startsWith('"')).toBe(true);
    if (split) expect(split.spec.copy.headline).toBe(split.spec.copy.headline.toUpperCase());
  });

  it("is deterministic for the same seed (reproducible, not random each call)", async () => {
    const opts = { prompt: "Launch week", businessName: "Baobab Glow", format: "static" as const, platform: "instagram_feed" as const, colors, conceptCount: 3, seed: "stable-seed" };
    const a = await generateDistinctAdConcepts(opts);
    const b = await generateDistinctAdConcepts(opts);
    expect(a.concepts.map((c) => c.spec.archetype)).toEqual(b.concepts.map((c) => c.spec.archetype));
    expect(a.concepts.map((c) => c.spec.copy.headline)).toEqual(b.concepts.map((c) => c.spec.copy.headline));
  });

  it("gives every sibling concept in ONE batch the SAME conceptGroupId — real variant-comparison grouping (lib/studio/ad-variant-metrics.ts), not one group per concept", async () => {
    const result = await generateDistinctAdConcepts({
      prompt: "Launch week",
      businessName: "Baobab Glow",
      format: "static",
      platform: "instagram_feed",
      colors,
      conceptCount: 4,
      seed: "group-seed",
    });
    const groupIds = result.concepts.map((c) => c.canvas.adCreative?.conceptGroupId);
    expect(new Set(groupIds).size).toBe(1);
    expect(groupIds[0]).toBeTruthy();
  });
});
