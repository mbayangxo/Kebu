import { afterEach, describe, expect, it, vi } from "vitest";
import { generateDistinctAdConcepts } from "@/lib/studio/ad-concepts-generate";
import { canvasDocumentSchema } from "@/lib/studio/canvas-document";

const ai = vi.hoisted(() => ({ chat: vi.fn() }));
vi.mock("@/lib/yande/gateway", () => ({ yandeChat: ai.chat }));

afterEach(() => {
  vi.unstubAllEnvs();
  ai.chat.mockReset();
});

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

describe("Campaign concept creation modes", () => {
  const input = {
    prompt: "Introduce the new collection",
    businessName: "Baobab Glow",
    format: "static" as const,
    platform: "instagram_feed" as const,
    colors,
    conceptCount: 1,
  };

  it("keeps native concept creation available with a configured provider and uses AI after opt-in", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "local-test-only");
    const manual = await generateDistinctAdConcepts(input);
    expect(ai.chat).not.toHaveBeenCalled();
    expect(manual.usedAi).toBe(false);
    expect(canvasDocumentSchema.safeParse(manual.concepts[0]?.canvas).success).toBe(true);

    ai.chat.mockResolvedValue({
      reply: JSON.stringify({ concepts: [{ headline: "First light", subheadline: "Meet the collection", cta: "Explore" }] }),
    });
    const assisted = await generateDistinctAdConcepts({ ...input, useAi: true });
    expect(ai.chat).toHaveBeenCalledOnce();
    expect(assisted.usedAi).toBe(true);
    expect(assisted.concepts[0]?.spec.copy.headline).toBe("First light");
    expect(canvasDocumentSchema.safeParse(assisted.concepts[0]?.canvas).success).toBe(true);
  });

  it("returns an editable concept when the requested provider is unavailable", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "local-test-only");
    ai.chat.mockRejectedValue(new Error("Provider unavailable"));
    const result = await generateDistinctAdConcepts({ ...input, useAi: true });
    expect(ai.chat).toHaveBeenCalledOnce();
    expect(result.usedAi).toBe(false);
    expect(canvasDocumentSchema.safeParse(result.concepts[0]?.canvas).success).toBe(true);
  });
});
