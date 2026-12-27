import { describe, expect, it } from "vitest";
import {
  AD_ARCHETYPES,
  archetypesForFormat,
  pickDistinctArchetypes,
  buildAdConceptCanvas,
  buildCarouselAdConcept,
  buildArchetypeLayers,
  applyMotionTiming,
  enforceBrandKit,
  batchResizeAdConcept,
  buildInteractiveAdDocument,
  attachSpaceReferenceToAdConcept,
  readableTextColor,
  adTemplateFromCanvas,
  adConceptSpecFromTemplate,
  AD_TEMPLATE_PUBLISHABLE_FORMATS,
  type AdConceptSpec,
} from "@/lib/studio/ad-concepts";
import { safeZoneRectFor } from "@/lib/studio/ad-format";
import { artboardSize, canvasDocumentSchema } from "@/lib/studio/canvas-document";
import type { BrandKitRow } from "@/lib/studio/brand-kit";

const colors = { background: "#0F0D33", accent: "#E05A2B", text: "#FFFFFF" };

function kit(): BrandKitRow {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    owner_id: "u1",
    business_id: null,
    name: "Baobab Glow",
    logo_url: "",
    primary_color: "#123456",
    accent_color: "#ABCDEF",
    background_color: "#FDFDF8",
    text_color: "#101010",
    font_display: "Fraunces",
    font_body: "system-ui",
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
}

describe("pickDistinctArchetypes", () => {
  it("is deterministic for a given seed and never repeats until the pool is exhausted", () => {
    const a = pickDistinctArchetypes(4, "campaign-123");
    const b = pickDistinctArchetypes(4, "campaign-123");
    expect(a).toEqual(b);
    expect(new Set(a).size).toBe(4);
  });

  it("different seeds genuinely produce different archetype orders/sets (not always archetype[0] first)", () => {
    const seeds = ["alpha", "beta", "gamma", "delta", "epsilon"];
    const firsts = seeds.map((s) => pickDistinctArchetypes(1, s)[0]);
    expect(new Set(firsts).size).toBeGreaterThan(1);
  });

  it("archetypesForFormat scopes carousel/ugc to their own dedicated archetype", () => {
    expect(archetypesForFormat("carousel")).toEqual(["grid_carousel_card"]);
    expect(archetypesForFormat("ugc")).toEqual(["ugc_caption_frame"]);
    expect(archetypesForFormat("static")).not.toContain("grid_carousel_card");
    expect(archetypesForFormat("static")).not.toContain("ugc_caption_frame");
  });
});

describe("buildArchetypeLayers — genuinely distinct compositions", () => {
  const area = safeZoneRectFor("instagram_feed");
  const base = { width: 1080, height: 1080, area, copy: { business: "Baobab Glow", headline: "Glow starts here", cta: "Shop now" }, colors };

  it("every archetype produces a structurally different set of layer ids (not the same boxes with different text)", () => {
    const idSets = AD_ARCHETYPES.map((a) => new Set(buildArchetypeLayers(a, base).map((l) => l.id)));
    for (let i = 0; i < idSets.length; i++) {
      for (let j = i + 1; j < idSets.length; j++) {
        // Not identical layer-id sets across archetypes.
        expect([...idSets[i]!].sort().join(",")).not.toBe([...idSets[j]!].sort().join(","));
      }
    }
  });

  it("minimal_badge has no full-bleed background image even when a product photo is given (airy, centered — not a hero crop)", () => {
    const layers = buildArchetypeLayers("minimal_badge", { ...base, productImageUrl: "https://example.com/p.png" });
    expect(layers.some((l) => l.type === "image")).toBe(false);
    expect(layers.some((l) => l.type === "ellipse")).toBe(true);
  });

  it("full_bleed_hero uses the product photo as a true full-bleed background when given", () => {
    const layers = buildArchetypeLayers("full_bleed_hero", { ...base, productImageUrl: "https://example.com/p.png" });
    const bg = layers.find((l) => l.id === "bg")!;
    expect(bg.type).toBe("image");
    expect(bg.width).toBe(base.width);
    expect(bg.height).toBe(base.height);
  });

  it("every produced layer validates against the real CanvasLayer schema (all archetypes, with and without a product photo)", () => {
    for (const archetype of AD_ARCHETYPES) {
      for (const productImageUrl of [undefined, "https://example.com/p.png"]) {
        const canvas = canvasDocumentSchema.parse({
          version: 2, width: base.width, height: base.height, backgroundColor: colors.background,
          layers: buildArchetypeLayers(archetype, { ...base, productImageUrl, copy: { ...base.copy, slideLabel: "1 / 3" } }),
          pages: [{ id: "p1", name: "p", width: base.width, height: base.height, backgroundColor: colors.background, layers: buildArchetypeLayers(archetype, { ...base, productImageUrl }) }],
        });
        expect(canvas.layers.length).toBeGreaterThan(0);
      }
    }
  });

  it("readableTextColor picks dark text on light accents and white text on dark accents", () => {
    expect(readableTextColor("#FFFFFF")).toBe("#15120B");
    expect(readableTextColor("#000000")).toBe("#FFFFFF");
  });
});

describe("buildAdConceptCanvas", () => {
  it("rejects a platform/format combination the platform doesn't support", () => {
    const spec: AdConceptSpec = { archetype: "full_bleed_hero", copy: { business: "B", headline: "H" }, colors };
    expect(() => buildAdConceptCanvas({ format: "outdoor", platform: "instagram_feed", spec })).toThrow();
  });

  it("builds a real, schema-valid canvas at the platform's own real artboard size and tags adCreative", () => {
    const spec: AdConceptSpec = { archetype: "bold_split", copy: { business: "Baobab Glow", headline: "Launch day" }, colors };
    const canvas = buildAdConceptCanvas({ format: "static", platform: "youtube_thumbnail", spec, conceptGroupId: "cg1" });
    const size = artboardSize("youtube_thumbnail");
    expect(canvas.width).toBe(size.width);
    expect(canvas.height).toBe(size.height);
    expect(canvas.adCreative).toMatchObject({ format: "static", platform: "youtube_thumbnail", archetype: "bold_split", conceptGroupId: "cg1" });
  });

  it("re-lays the SAME archetype+copy out correctly at a very different aspect ratio (real reflow, not a stretch)", () => {
    const spec: AdConceptSpec = { archetype: "full_bleed_hero", copy: { business: "B", headline: "H", cta: "Go" }, colors };
    const square = buildAdConceptCanvas({ format: "static", platform: "instagram_feed", spec });
    const tall = buildAdConceptCanvas({ format: "static", platform: "youtube_thumbnail", spec });
    expect(square.width).not.toBe(tall.width);
    expect(square.height).not.toBe(tall.height);
    // Headline stays inside each one's own canvas bounds, not copy-pasted raw pixel coords.
    for (const c of [square, tall]) {
      const headline = c.layers.find((l) => l.id === "headline")!;
      expect(headline.x + headline.width).toBeLessThanOrEqual(c.width + 1);
      expect(headline.y + headline.height).toBeLessThanOrEqual(c.height + 1);
    }
  });
});

describe("buildCarouselAdConcept", () => {
  it("builds one document with one page per slide, sharing the same visual system", () => {
    const canvas = buildCarouselAdConcept({
      platform: "instagram_feed",
      colors,
      slides: [
        { business: "Baobab Glow", headline: "Step 1: Cleanse" },
        { business: "Baobab Glow", headline: "Step 2: Glow" },
        { business: "Baobab Glow", headline: "Step 3: Shine" },
      ],
    });
    expect(canvas.pages).toHaveLength(3);
    expect(canvas.adCreative?.format).toBe("carousel");
    canvas.pages.forEach((p, i) => {
      expect(p.layers.some((l) => l.text?.includes(`Step ${i + 1}`))).toBe(true);
      expect(p.layers.some((l) => l.text === `${i + 1} / 3`)).toBe(true);
      expect(p.backgroundColor).toBe(colors.background);
    });
  });

  it("rejects an empty slide list and a platform that doesn't support carousel", () => {
    expect(() => buildCarouselAdConcept({ platform: "instagram_feed", colors, slides: [] })).toThrow();
    expect(() => buildCarouselAdConcept({ platform: "billboard", colors, slides: [{ business: "B", headline: "H" }] })).toThrow();
  });
});

describe("applyMotionTiming", () => {
  it("staggers the headline/subheadline/CTA with real, increasing entrance delays", () => {
    const spec: AdConceptSpec = { archetype: "full_bleed_hero", copy: { business: "B", headline: "H", subheadline: "S", cta: "Go" }, colors };
    const canvas = buildAdConceptCanvas({ format: "motion", platform: "instagram_feed", spec });
    const animated = applyMotionTiming(canvas);
    const headline = animated.layers.find((l) => l.id === "headline")!;
    const sub = animated.layers.find((l) => l.id === "sub")!;
    const cta = animated.layers.find((l) => l.id === "cta")!;
    expect(headline.animationPreset).toBeDefined();
    expect(sub.animationDelayMs ?? 0).toBeGreaterThan(headline.animationDelayMs ?? 0);
    expect(cta.animationPreset).toBe("pop");
    expect(animated.adCreative?.format).toBe("motion");
  });
});

describe("enforceBrandKit", () => {
  it("overwrites the canvas's colors/fonts with the real Brand Kit's own tokens, keeping adCreative tagging", () => {
    const spec: AdConceptSpec = { archetype: "bold_split", copy: { business: "B", headline: "H" }, colors };
    const canvas = buildAdConceptCanvas({ format: "static", platform: "instagram_feed", spec, conceptGroupId: "cg1" });
    const applied = enforceBrandKit(canvas, kit());
    expect(applied.backgroundColor.toLowerCase()).toBe("#fdfdf8");
    expect(applied.adCreative?.conceptGroupId).toBe("cg1");
  });
});

describe("batchResizeAdConcept", () => {
  it("re-renders one approved concept at every requested platform that supports the format, skipping those that don't", () => {
    const spec: AdConceptSpec = { archetype: "full_bleed_hero", copy: { business: "B", headline: "H" }, colors };
    const results = batchResizeAdConcept(spec, "static", ["instagram_feed", "instagram_story", "billboard"], "cg1");
    expect(results.map((r) => r.platform).sort()).toEqual(["instagram_feed", "instagram_story"].sort());
    for (const r of results) {
      expect(r.canvas.adCreative?.conceptGroupId).toBe("cg1");
      const size = artboardSize(r.platform === "instagram_feed" ? "instagram_post" : "instagram_story");
      expect(r.canvas.width).toBe(size.width);
    }
  });
});

describe("buildInteractiveAdDocument", () => {
  it("translates a static concept to a real KCD document with a real, validated click -> open-url action on the CTA", () => {
    const spec: AdConceptSpec = { archetype: "bold_split", copy: { business: "B", headline: "H", cta: "Shop" }, colors };
    const canvas = buildAdConceptCanvas({ format: "interactive", platform: "instagram_feed", spec });
    const { document, warnings } = buildInteractiveAdDocument(canvas, { url: "https://example.com/shop" });
    const ctaNode = Object.values(document.nodes).find((n) => n.interactionAction !== undefined);
    expect(ctaNode).toBeDefined();
    expect(ctaNode!.interactionAction).toMatchObject({ trigger: "click", action: "open-url", url: "https://example.com/shop" });
    expect(warnings.some((w) => w.includes("No translated CTA"))).toBe(false);
  });

  it("names the gap honestly when the CTA layer id isn't found, instead of silently attaching nothing", () => {
    const spec: AdConceptSpec = { archetype: "bold_split", copy: { business: "B", headline: "H" }, colors };
    const canvas = buildAdConceptCanvas({ format: "interactive", platform: "instagram_feed", spec });
    const { warnings } = buildInteractiveAdDocument(canvas, { url: "https://example.com/x", ctaLayerId: "does_not_exist" });
    expect(warnings.some((w) => w.includes('No translated CTA layer "does_not_exist"'))).toBe(true);
  });
});

describe("attachSpaceReferenceToAdConcept", () => {
  it("tags a canvas as a 3d-format ad referencing a real immersive-space document id, without inventing new 3D content", () => {
    const spec: AdConceptSpec = { archetype: "full_bleed_hero", copy: { business: "B", headline: "H" }, colors };
    const canvas = buildAdConceptCanvas({ format: "static", platform: "instagram_feed", spec });
    const tagged = attachSpaceReferenceToAdConcept(canvas, "space-doc-123");
    expect(tagged.adCreative).toMatchObject({ format: "3d", spaceDocumentId: "space-doc-123" });
    expect(tagged.layers).toEqual(canvas.layers);
  });
});

describe("adTemplateFromCanvas / adConceptSpecFromTemplate — marketplace Asset round trip", () => {
  it("builds a publishable template from a real generated static concept, reading the real generation inputs (not reverse-parsed layer text)", () => {
    const spec: AdConceptSpec = { archetype: "quote_overlay", copy: { business: "Baobab Glow", headline: "Great oil", subheadline: "Try it", cta: "Shop" }, colors };
    const canvas = buildAdConceptCanvas({ format: "static", platform: "instagram_feed", spec });
    const result = adTemplateFromCanvas(canvas, "Quote starter");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.payload).toMatchObject({
      name: "Quote starter",
      format: "static",
      archetype: "quote_overlay",
      suggestedCopy: { headline: "Great oil", subheadline: "Try it", cta: "Shop" },
      suggestedColors: colors,
    });
  });

  it("refuses a canvas that wasn't generated by Advertising & Campaign Studio at all", () => {
    const plain = buildAdConceptCanvas({ format: "static", platform: "instagram_feed", spec: { archetype: "bold_split", copy: { business: "B", headline: "H" }, colors } });
    const stripped = { ...plain, adCreative: undefined };
    const result = adTemplateFromCanvas(stripped, "x");
    expect(result.ok).toBe(false);
  });

  it("refuses formats that don't honestly transfer to another business (carousel, interactive, 3d) rather than publishing a misleading template", () => {
    const carousel = buildCarouselAdConcept({ platform: "instagram_feed", colors, slides: [{ business: "B", headline: "H1" }, { business: "B", headline: "H2" }] });
    expect(adTemplateFromCanvas(carousel, "x").ok).toBe(false);
    const spec: AdConceptSpec = { archetype: "full_bleed_hero", copy: { business: "B", headline: "H" }, colors };
    const threeD = attachSpaceReferenceToAdConcept(buildAdConceptCanvas({ format: "static", platform: "instagram_feed", spec }), "space-1");
    expect(adTemplateFromCanvas(threeD, "x").ok).toBe(false);
    // The excluded formats have no overlap with the publishable list at the TYPE level too —
    // TS itself would fail to compile if "carousel"/"interactive"/"3d" were ever added back.
    expect((AD_TEMPLATE_PUBLISHABLE_FORMATS as readonly string[]).includes("carousel")).toBe(false);
    expect((AD_TEMPLATE_PUBLISHABLE_FORMATS as readonly string[]).includes("interactive")).toBe(false);
    expect((AD_TEMPLATE_PUBLISHABLE_FORMATS as readonly string[]).includes("3d")).toBe(false);
  });

  it("adConceptSpecFromTemplate hands back a real spec with the BUYER's own business name, not the seller's", () => {
    const spec: AdConceptSpec = { archetype: "minimal_badge", copy: { business: "Seller Co", headline: "Starter headline", cta: "Explore" }, colors };
    const canvas = buildAdConceptCanvas({ format: "static", platform: "instagram_feed", spec });
    const template = adTemplateFromCanvas(canvas, "Minimal starter");
    expect(template.ok).toBe(true);
    if (!template.ok) return;
    const applied = adConceptSpecFromTemplate(template.payload, { businessName: "Buyer Co" });
    expect(applied.copy.business).toBe("Buyer Co");
    expect(applied.copy.headline).toBe("Starter headline");
    expect(applied.archetype).toBe("minimal_badge");
    expect(applied.colors).toEqual(colors);
    // Applying it actually builds a real, valid canvas.
    const rebuilt = buildAdConceptCanvas({ format: "static", platform: "instagram_feed", spec: applied });
    expect(canvasDocumentSchema.safeParse(rebuilt).success).toBe(true);
    expect(rebuilt.layers.some((l) => l.text === "Buyer Co")).toBe(true);
  });

  it("adConceptSpecFromTemplate lets the buyer override colors (e.g. their own Brand Kit) instead of the seller's suggested ones", () => {
    const spec: AdConceptSpec = { archetype: "bold_split", copy: { business: "Seller Co", headline: "H" }, colors };
    const template = adTemplateFromCanvas(buildAdConceptCanvas({ format: "static", platform: "instagram_feed", spec }), "x");
    expect(template.ok).toBe(true);
    if (!template.ok) return;
    const buyerColors = { background: "#111111", accent: "#22AA55" };
    const applied = adConceptSpecFromTemplate(template.payload, { businessName: "Buyer Co", colors: buyerColors });
    expect(applied.colors).toEqual(buyerColors);
  });
});
