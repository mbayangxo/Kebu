import { describe, expect, it } from "vitest";
import {
  fallbackStudioPresentationPack,
  studioPresentationBriefSchema,
} from "@/lib/studio/ai-presentation";
import { canvasDocumentSchema } from "@/lib/studio/canvas-document";

describe("Studio AI-generated presentations — brief + fallback deck", () => {
  it("validates presentation briefs", () => {
    expect(studioPresentationBriefSchema.safeParse({ prompt: "short" }).success).toBe(false);
    const parsed = studioPresentationBriefSchema.safeParse({
      prompt: "Pitch my Dakar skincare brand to a distributor",
      businessName: "Baobab Glow",
    });
    expect(parsed.success).toBe(true);
    // slideCount defaults, and is bounded 3-12 by the schema.
    if (parsed.success) expect(parsed.data.slideCount).toBe(6);
    expect(
      studioPresentationBriefSchema.safeParse({ prompt: "Launch my brand", slideCount: 2 }).success,
    ).toBe(false);
    expect(
      studioPresentationBriefSchema.safeParse({ prompt: "Launch my brand", slideCount: 13 }).success,
    ).toBe(false);
  });

  it("builds a real, editable multi-page deck without AI — never a flattened single image", () => {
    const pack = fallbackStudioPresentationPack(
      studioPresentationBriefSchema.parse({
        prompt: "I run a Senegalese skincare company and need to pitch distributors on our oils",
        businessName: "Baobab Glow",
      }),
    );
    expect(pack.usedAi).toBe(false);
    expect(pack.fallback).toBe(true);
    expect(canvasDocumentSchema.safeParse(pack.canvas).success).toBe(true);
    // A deck, not a single slide: multiple real Studio pages.
    expect(pack.canvas.pages.length).toBeGreaterThanOrEqual(4);
    // First page is the title slide and carries the business name.
    expect(pack.canvas.pages[0]!.layers.some((l) => l.text?.includes("Baobab Glow"))).toBe(true);
    // Last page is the closing slide.
    expect(pack.canvas.pages.at(-1)!.name).toBe("Closing");
    // Every page is a real pitch-deck-sized artboard (1920x1080), not a cropped placeholder.
    for (const page of pack.canvas.pages) {
      expect(page.width).toBe(1920);
      expect(page.height).toBe(1080);
      expect(page.layers.length).toBeGreaterThan(0);
    }
  });

  it("never fabricates specific facts in the fallback — only generic, honest copy plus the owner's own words", () => {
    const pack = fallbackStudioPresentationPack(
      studioPresentationBriefSchema.parse({
        prompt: "We sell handwoven baskets from artisans in Thies",
        businessName: "Thies Baskets",
      }),
    );
    const allText = pack.canvas.pages.flatMap((p) => p.layers.map((l) => l.text ?? "")).join(" ");
    // The brief's own words are allowed to appear...
    expect(allText).toContain("Thies");
    // ...but no invented numbers, named clients or testimonials are introduced.
    expect(allText).not.toMatch(/\b\d{2,}%|\$\d|testimonial|client:/i);
  });

  it("gives every slide a distinct, stable id (no accidental layer/page collisions across slides)", () => {
    const pack = fallbackStudioPresentationPack(
      studioPresentationBriefSchema.parse({ prompt: "A generic test brief for id uniqueness checking" }),
    );
    const pageIds = pack.canvas.pages.map((p) => p.id);
    expect(new Set(pageIds).size).toBe(pageIds.length);
    const layerIds = pack.canvas.pages.flatMap((p) => p.layers.map((l) => l.id));
    expect(new Set(layerIds).size).toBe(layerIds.length);
  });
});
