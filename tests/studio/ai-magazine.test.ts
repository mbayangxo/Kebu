import { describe, expect, it } from "vitest";
import {
  fallbackStudioMagazinePack,
  studioMagazineBriefSchema,
} from "@/lib/studio/ai-magazine";
import { canvasDocumentSchema } from "@/lib/studio/canvas-document";

describe("Studio AI-generated magazines/catalogs — brief validation", () => {
  it("validates editorial briefs", () => {
    expect(studioMagazineBriefSchema.safeParse({ prompt: "short" }).success).toBe(false);
    expect(
      studioMagazineBriefSchema.safeParse({ prompt: "A warm editorial feature on my skincare brand", businessName: "Baobab Glow" }).success,
    ).toBe(true);
  });

  it("requires at least one product for catalog mode", () => {
    expect(
      studioMagazineBriefSchema.safeParse({ kind: "catalog", prompt: "A product catalog for my shop" }).success,
    ).toBe(false);
    expect(
      studioMagazineBriefSchema.safeParse({
        kind: "catalog",
        prompt: "A product catalog for my shop",
        products: [{ name: "Argan oil", priceLabel: "5,000 CFA" }],
      }).success,
    ).toBe(true);
  });
});

describe("Studio AI-generated magazines — editorial fallback", () => {
  it("builds a real, editable multi-page editorial — a cover plus real text spreads", () => {
    const pack = fallbackStudioMagazinePack(
      studioMagazineBriefSchema.parse({
        prompt: "I run a Senegalese skincare company and want a feature on our new oils",
        businessName: "Baobab Glow",
      }),
    );
    expect(pack.usedAi).toBe(false);
    expect(pack.fallback).toBe(true);
    expect(canvasDocumentSchema.safeParse(pack.canvas).success).toBe(true);
    expect(pack.canvas.pages.length).toBeGreaterThanOrEqual(3);
    expect(pack.canvas.pages[0]!.name).toBe("Cover");
    expect(pack.canvas.pages[0]!.layers.some((l) => l.text?.toLowerCase().includes("baobab glow"))).toBe(true);
    // No photos were supplied — no image layer is fabricated.
    expect(pack.canvas.layers.some((l) => l.type === "image")).toBe(false);
  });

  it("places the owner's own real photos on spreads when supplied, never fabricated ones", () => {
    const pack = fallbackStudioMagazinePack(
      studioMagazineBriefSchema.parse({
        prompt: "A generic test brief with a reference photo",
        ownerImageUrls: ["https://my-project.supabase.co/a.jpg"],
      }),
    );
    const imageLayers = pack.canvas.pages.flatMap((p) => p.layers).filter((l) => l.type === "image");
    expect(imageLayers).toHaveLength(1);
    expect(imageLayers[0]!.imageUrl).toBe("https://my-project.supabase.co/a.jpg");
  });

  it("never fabricates specific facts — only generic, honest copy plus the owner's own words", () => {
    const pack = fallbackStudioMagazinePack(
      studioMagazineBriefSchema.parse({
        prompt: "We sell handwoven baskets from artisans in Thies",
        businessName: "Thies Baskets",
      }),
    );
    const allText = pack.canvas.pages.flatMap((p) => p.layers.map((l) => l.text ?? "")).join(" ");
    expect(allText).toMatch(/Thies/i);
    expect(allText).not.toMatch(/\b\d{2,}%|\$\d|testimonial|client:/i);
  });
});

describe("Studio AI-generated catalogs — fallback", () => {
  it("builds a real, editable catalog from the owner's own real products, never invented ones", () => {
    const products = [
      { name: "Argan oil 100ml", priceLabel: "5,000 CFA" },
      { name: "Shea butter", priceLabel: "3,500 CFA", imageUrl: "https://my-project.supabase.co/shea.jpg" },
      { name: "Face serum", priceLabel: "7,000 CFA" },
    ];
    const pack = fallbackStudioMagazinePack(
      studioMagazineBriefSchema.parse({ kind: "catalog", prompt: "Our skincare product catalog", businessName: "Baobab Glow", products }),
    );
    expect(canvasDocumentSchema.safeParse(pack.canvas).success).toBe(true);
    // Cover + one grid page for 3 products.
    expect(pack.canvas.pages).toHaveLength(2);
    const allText = pack.canvas.pages.flatMap((p) => p.layers.map((l) => l.text ?? "")).join(" | ");
    for (const product of products) {
      expect(allText).toContain(product.name);
      expect(allText).toContain(product.priceLabel);
    }
    // Only the one product that actually has a photo gets an image layer.
    const imageLayers = pack.canvas.pages.flatMap((p) => p.layers).filter((l) => l.type === "image");
    expect(imageLayers).toHaveLength(1);
    expect(imageLayers[0]!.imageUrl).toBe("https://my-project.supabase.co/shea.jpg");
  });

  it("paginates a larger catalog across multiple real grid pages", () => {
    const products = Array.from({ length: 13 }, (_, i) => ({ name: `Product ${i + 1}`, priceLabel: "1,000 CFA" }));
    const pack = fallbackStudioMagazinePack(
      studioMagazineBriefSchema.parse({ kind: "catalog", prompt: "A larger catalog for pagination testing", products }),
    );
    // Cover + ceil(13/6) = 3 grid pages.
    expect(pack.canvas.pages).toHaveLength(4);
    const allText = pack.canvas.pages.flatMap((p) => p.layers.map((l) => l.text ?? "")).join(" | ");
    for (const product of products) expect(allText).toContain(product.name);
  });

  it("gives every layer across every page a distinct, stable id", () => {
    const products = [{ name: "A", priceLabel: "1" }, { name: "B", priceLabel: "2" }];
    const pack = fallbackStudioMagazinePack(
      studioMagazineBriefSchema.parse({ kind: "catalog", prompt: "A generic catalog test brief", products }),
    );
    const ids = pack.canvas.pages.flatMap((p) => p.layers.map((l) => l.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
});
