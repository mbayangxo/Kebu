import { describe, expect, it } from "vitest";
import {
  assetPromptBriefSchema,
  buildAssetPromptSystemPrompt,
  generatedAssetPromptSchema,
  generateAssetPrompts,
} from "@/lib/create/asset-prompt-gen";

describe("asset prompt brief schema", () => {
  it("accepts a minimal brief with defaults", () => {
    const parsed = assetPromptBriefSchema.safeParse({ category: "editorial_photography", subject: "a woman in a red dress on a city street" });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.collectionSize).toBe(1);
      expect(parsed.data.representsRealPerson).toBe(false);
    }
  });

  it("rejects an unknown category", () => {
    const parsed = assetPromptBriefSchema.safeParse({ category: "not_a_real_category", subject: "x" });
    expect(parsed.success).toBe(false);
  });

  it("rejects an empty subject", () => {
    const parsed = assetPromptBriefSchema.safeParse({ category: "object", subject: "" });
    expect(parsed.success).toBe(false);
  });

  it("bounds collectionSize to 1-8", () => {
    expect(assetPromptBriefSchema.safeParse({ category: "object", subject: "x", collectionSize: 0 }).success).toBe(false);
    expect(assetPromptBriefSchema.safeParse({ category: "object", subject: "x", collectionSize: 9 }).success).toBe(false);
    expect(assetPromptBriefSchema.safeParse({ category: "object", subject: "x", collectionSize: 8 }).success).toBe(true);
  });
});

describe("generated asset prompt schema", () => {
  it("requires at least one prompt and shared style notes", () => {
    expect(generatedAssetPromptSchema.safeParse({ sharedStyleNotes: "warm light", prompts: [] }).success).toBe(false);
    expect(
      generatedAssetPromptSchema.safeParse({
        sharedStyleNotes: "warm golden-hour light, 85mm portrait lens",
        prompts: [{ label: "Hero shot", prompt: "A real usable prompt." }],
      }).success,
    ).toBe(true);
  });
});

describe("buildAssetPromptSystemPrompt", () => {
  it("carries the subject through exactly, never invents one", () => {
    const prompt = buildAssetPromptSystemPrompt({
      category: "fashion_photography",
      subject: "a tall model in a pink tulle gown",
      collectionSize: 1,
      representsRealPerson: false,
    });
    expect(prompt).toContain("a tall model in a pink tulle gown");
    expect(prompt).toContain("does not depict any specific real person");
  });

  it("asks for identity preservation language when representing a real person", () => {
    const prompt = buildAssetPromptSystemPrompt({
      category: "editorial_photography",
      subject: "the customer in a studio portrait",
      collectionSize: 1,
      representsRealPerson: true,
    });
    expect(prompt).toContain("REAL, SPECIFIC person");
    expect(prompt).toContain("preserve THIS person's actual facial features");
  });

  it("asks for a coherent collection with shared lighting/perspective/color language when collectionSize > 1", () => {
    const prompt = buildAssetPromptSystemPrompt({
      category: "architectural_photography",
      subject: "a row of brownstones",
      collectionSize: 4,
      representsRealPerson: false,
    });
    expect(prompt).toContain("exactly 4 related prompts");
    expect(prompt).toContain("same lighting direction, camera perspective, color palette");
  });

  it("asks for a clean extractable background on transparent-cutout assets", () => {
    const prompt = buildAssetPromptSystemPrompt({
      category: "transparent_cutout",
      subject: "a pair of glasses",
      collectionSize: 1,
      representsRealPerson: false,
    });
    expect(prompt).toContain("plain, uncluttered, high-contrast background");
  });
});

describe("generateAssetPrompts", () => {
  it("refuses to proceed when representsRealPerson is set with no reference image", async () => {
    const result = await generateAssetPrompts({
      brief: { category: "editorial_photography", subject: "the customer", collectionSize: 1, representsRealPerson: true },
      userId: null,
      referenceImages: [],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("reference photo");
  });
});
