import { describe, expect, it } from "vitest";
import {
  fallbackStudioMoodboardPack,
  studioMoodboardBriefSchema,
} from "@/lib/studio/ai-moodboard";
import { canvasDocumentSchema } from "@/lib/studio/canvas-document";
import { STUDIO_FONTS_CATALOG } from "@/lib/studio/fonts-catalog";

const REAL_FONT_FAMILIES = new Set(STUDIO_FONTS_CATALOG.map((f) => f.family));

describe("Studio AI-generated moodboards — brief + fallback board", () => {
  it("validates moodboard briefs", () => {
    expect(studioMoodboardBriefSchema.safeParse({ prompt: "short" }).success).toBe(false);
    const parsed = studioMoodboardBriefSchema.safeParse({
      prompt: "A warm, editorial skincare brand from Dakar",
      businessName: "Baobab Glow",
    });
    expect(parsed.success).toBe(true);
    expect(
      studioMoodboardBriefSchema.safeParse({ prompt: "Launch my brand", ownerImageUrls: Array(5).fill("https://my-project.supabase.co/x.jpg") }).success,
    ).toBe(false);
  });

  it("builds a real, editable single-page moodboard — never fabricated photography", () => {
    const pack = fallbackStudioMoodboardPack(
      studioMoodboardBriefSchema.parse({
        prompt: "A warm, editorial skincare brand from Dakar using natural oils",
        businessName: "Baobab Glow",
      }),
    );
    expect(pack.usedAi).toBe(false);
    expect(pack.fallback).toBe(true);
    expect(canvasDocumentSchema.safeParse(pack.canvas).success).toBe(true);
    expect(pack.canvas.pages).toHaveLength(1);
    expect(pack.canvas.width).toBe(1600);
    expect(pack.canvas.height).toBe(1000);
    // A real color palette (rect swatches), not a photo collage.
    const swatches = pack.canvas.layers.filter((l) => l.type === "rect" && l.name?.startsWith("Swatch"));
    expect(swatches.length).toBeGreaterThanOrEqual(4);
    for (const swatch of swatches) {
      expect(swatch.fill).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(swatch.imageUrl).toBeUndefined();
    }
    // No layer claims to be a photo (imageUrl) unless the owner actually supplied one.
    expect(pack.canvas.layers.some((l) => l.type === "image")).toBe(false);
  });

  it("only ever uses real, loadable Studio fonts — never an invented family", () => {
    const pack = fallbackStudioMoodboardPack(
      studioMoodboardBriefSchema.parse({ prompt: "A generic test brief for font checking" }),
    );
    const headline = pack.canvas.layers.find((l) => l.name === "Headline specimen");
    const body = pack.canvas.layers.find((l) => l.name === "Body specimen");
    expect(headline?.fontFamily).toBeTruthy();
    expect(REAL_FONT_FAMILIES.has(headline!.fontFamily!)).toBe(true);
    expect(REAL_FONT_FAMILIES.has(body!.fontFamily!) || body!.fontFamily === "system-ui").toBe(true);
  });

  it("places the owner's own real images as real tiles when supplied, never as fabricated media", () => {
    const pack = fallbackStudioMoodboardPack(
      studioMoodboardBriefSchema.parse({
        prompt: "A generic test brief with reference photos",
        ownerImageUrls: ["https://my-project.supabase.co/a.jpg", "https://my-project.supabase.co/b.jpg"],
      }),
    );
    const imageLayers = pack.canvas.layers.filter((l) => l.type === "image");
    expect(imageLayers).toHaveLength(2);
    expect(imageLayers.map((l) => l.imageUrl)).toEqual(["https://my-project.supabase.co/a.jpg", "https://my-project.supabase.co/b.jpg"]);
  });

  it("never fabricates specific facts — only generic, honest copy plus the owner's own words", () => {
    const pack = fallbackStudioMoodboardPack(
      studioMoodboardBriefSchema.parse({
        prompt: "We sell handwoven baskets from artisans in Thies",
        businessName: "Thies Baskets",
      }),
    );
    const allText = pack.canvas.layers.map((l) => l.text ?? "").join(" ");
    expect(allText).toMatch(/Thies/i);
    expect(allText).not.toMatch(/\b\d{2,}%|\$\d|testimonial|client:/i);
  });

  it("gives every layer a distinct, stable id", () => {
    const pack = fallbackStudioMoodboardPack(
      studioMoodboardBriefSchema.parse({ prompt: "A generic test brief for id uniqueness checking" }),
    );
    const ids = pack.canvas.layers.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
