/**
 * Advertising & Campaign Studio — genuinely distinct Yandé-generated ad concepts, Static Ad
 * Studio detail, and the per-format hand-off to the engines that already exist.
 *
 * Roadmap: docs/product/KEBU-STUDIO-PROFESSIONAL-DEPARTMENTS-ROADMAP.md §4. The pre-existing
 * `generateStudioCampaignWithAi()` (lib/studio/ai-generate.ts) produces real editable canvases,
 * but every one of them uses the *same* layout function (`canvasFromCopy`) at a different
 * artboard size — genuinely different copy, but a superficial resize of one layout, which is
 * exactly the "reskinned near-duplicate" failure mode the owner's directive calls out by name.
 * This module adds real structural variety: a small library of layout *archetypes*, each a
 * pure function producing a materially different arrangement of layers (not just different
 * text in the same boxes) — and generates N concepts by assigning a *different* archetype to
 * each one, so "genuinely distinct" is true by construction, with or without the AI path.
 *
 * Reuses, never duplicates: `CanvasDocument`/layers (lib/studio/canvas-document.ts) — the same
 * document Studio already edits, exports and animates; `applyBrandKitToCanvas`
 * (lib/studio/brand-apply.ts) for real Brand Kit enforcement; the shared Yandé gateway
 * (lib/yande/gateway.ts) for the AI path, with the same honest no-key fallback discipline as
 * every other Studio generator; `kcdFromCanvasDocument` (lib/create/kcd-canvas-translator.ts)
 * for the "interactive" format's real click action, rendered by Builder's own native primitives
 * — not a second interaction engine. Product photography masking already has a real pipeline
 * (lib/create/cutout-mask.ts + lib/create/product-photo.ts, behind app/components/create/
 * cutout-studio.tsx); this module *consumes* an already-exported, already-masked cutout image
 * URL rather than re-implementing masking.
 *
 * Honestly out of scope for this module (named, not silently skipped): "video" and "3d" ad
 * formats are not CanvasDocuments at all. A video-format ad is an existing Studio Video Studio
 * project (`studio_video_projects`, already linkable via a campaign's own `video_project_ids`)
 * — there is no separate "ad video" document type to build here. A 3D-format ad is an existing,
 * real immersive-space document (lib/create/immersive-space.ts) — this module can *reference*
 * one (`attachSpaceReferenceToAdConcept`) but does not generate new 3D scenes; building new 3D
 * ad content is the 3D engine's own, separately-scoped work, not Advertising & Campaign
 * Studio's.
 */
import { z } from "zod";
import {
  canvasDocumentSchema,
  newPageId,
  type CanvasDocument,
  type CanvasLayer,
  type AdCreativeMeta,
} from "@/lib/studio/canvas-document";
import { artboardSize } from "@/lib/studio/canvas-document";
import {
  AD_FORMATS,
  AD_PLATFORM_SPECS,
  safeZoneRectFor,
  type AdFormat,
  type AdPlatformKey,
  type SafeZoneRect,
} from "@/lib/studio/ad-format";
import { applyBrandKitToCanvas } from "@/lib/studio/brand-apply";
import type { BrandKitRow } from "@/lib/studio/brand-kit";
import {
  kcdFromCanvasDocument,
  type KcdFromCanvasResult,
} from "@/lib/create/kcd-canvas-translator";
import { interactionActionSchema } from "@/lib/creative-core/interaction-action";
import type { KcdDocument } from "@/lib/creative-core";

// ---------------------------------------------------------------------------
// Archetypes — each one a materially different composition, not a resize.
// ---------------------------------------------------------------------------

export const AD_ARCHETYPES = [
  "full_bleed_hero",
  "bold_split",
  "minimal_badge",
  "quote_overlay",
  "grid_carousel_card",
  "ugc_caption_frame",
] as const;
export type AdArchetype = (typeof AD_ARCHETYPES)[number];

export const AD_ARCHETYPE_LABELS: Record<AdArchetype, string> = {
  full_bleed_hero: "Full-bleed hero",
  bold_split: "Bold split",
  minimal_badge: "Minimal badge",
  quote_overlay: "Quote overlay",
  grid_carousel_card: "Carousel card",
  ugc_caption_frame: "UGC caption frame",
};

/** Which archetypes a format can genuinely use. Carousel/UGC each have one dedicated,
 * format-shaped archetype; every other format draws from the general static set. */
export function archetypesForFormat(format: AdFormat): AdArchetype[] {
  if (format === "carousel") return ["grid_carousel_card"];
  if (format === "ugc") return ["ugc_caption_frame"];
  return ["full_bleed_hero", "bold_split", "minimal_badge", "quote_overlay"];
}

/** Deterministic, seeded, no-repeat-until-exhausted archetype picker — so even the no-AI
 * fallback path produces structurally distinct concepts, not N copies of archetype[0]. */
export function pickDistinctArchetypes(count: number, seed: string, pool: readonly AdArchetype[] = AD_ARCHETYPES): AdArchetype[] {
  const n = Math.max(1, Math.min(12, Math.trunc(count)));
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  const ordered = pool.length ? pool : AD_ARCHETYPES;
  const start = hash % ordered.length;
  const picks: AdArchetype[] = [];
  for (let i = 0; i < n; i++) picks.push(ordered[(start + i) % ordered.length]!);
  return picks;
}

export type AdConceptCopy = {
  business: string;
  headline: string;
  subheadline?: string;
  cta?: string;
  /** Carousel only: 1-based slide number and total slide count, e.g. "2 of 4". */
  slideLabel?: string;
};

export type AdConceptColors = {
  background: string;
  accent: string;
  text?: string;
};

export type AdConceptSpec = {
  archetype: AdArchetype;
  copy: AdConceptCopy;
  colors: AdConceptColors;
  /** Already-masked product cutout (see module doc) — a plain https:// or /path image. */
  productImageUrl?: string;
};

function hexDigits(hex: string): string | null {
  const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!m) return null;
  const h = m[1]!;
  return h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
}

/** Simple relative-luminance heuristic so generated text stays legible on whatever accent/
 * background color a brand kit supplies — not a full WCAG contrast solver. */
export function readableTextColor(bgHex: string): string {
  const h = hexDigits(bgHex);
  if (!h) return "#FFFFFF";
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luminance > 0.62 ? "#15120B" : "#FFFFFF";
}

/** Font size as a fraction of the artboard width, clamped to the real CanvasLayer schema's
 * 8-200 range — a billboard-wide quote glyph or a tiny email-header label must still validate. */
function fs(width: number, fraction: number): number {
  return Math.max(8, Math.min(200, Math.round(width * fraction)));
}

function textLayer(partial: Partial<CanvasLayer> & { id: string; x: number; y: number; width: number; height: number; text: string }): CanvasLayer {
  const defaults = {
    type: "text" as const,
    name: "Text",
    rotation: 0,
    opacity: 1,
    locked: false,
    fontSize: 28,
    fontFamily: "system-ui",
    fontWeight: "400",
    color: "#FFFFFF",
    textAlign: "left" as const,
  };
  return { ...defaults, ...partial } as CanvasLayer;
}

function rectLayer(partial: Partial<CanvasLayer> & { id: string; x: number; y: number; width: number; height: number }): CanvasLayer {
  const defaults = { type: "rect" as const, name: "Rect", rotation: 0, opacity: 1, locked: false, fill: "#000000" };
  return { ...defaults, ...partial } as CanvasLayer;
}

function ellipseLayer(partial: Partial<CanvasLayer> & { id: string; x: number; y: number; width: number; height: number }): CanvasLayer {
  return { ...rectLayer(partial), ...partial, type: "ellipse" } as CanvasLayer;
}

function imageLayer(partial: Partial<CanvasLayer> & { id: string; x: number; y: number; width: number; height: number; imageUrl: string }): CanvasLayer {
  const defaults = { type: "image" as const, name: "Image", rotation: 0, opacity: 1, locked: false, objectFit: "cover" as const };
  return { ...defaults, ...partial } as CanvasLayer;
}

type ArchetypeOpts = {
  width: number;
  height: number;
  area: SafeZoneRect;
  copy: AdConceptCopy;
  colors: AdConceptColors;
  productImageUrl?: string;
};

function buildFullBleedHero(o: ArchetypeOpts): CanvasLayer[] {
  const { width, height, area, copy, colors } = o;
  const layers: CanvasLayer[] = [];
  if (o.productImageUrl) {
    layers.push(imageLayer({ id: "bg", x: 0, y: 0, width, height, imageUrl: o.productImageUrl, name: "Background photo" }));
  } else {
    layers.push(rectLayer({ id: "bg", x: 0, y: 0, width, height, fill: colors.background, name: "Background" }));
  }
  // Scrim band so text stays legible over a photo, using the real gradient support rect
  // layers already have — not a flat guess at opacity.
  const scrimH = Math.round(height * 0.42);
  layers.push(rectLayer({
    id: "scrim", x: 0, y: height - scrimH, width, height: scrimH,
    fill: "#000000", fillType: "linear_gradient", gradientFrom: "#00000000", gradientTo: "#000000CC", gradientAngle: 0,
    name: "Scrim",
  }));
  layers.push(textLayer({
    id: "headline", x: area.x, y: height - scrimH * 0.72, width: area.width, height: scrimH * 0.4,
    text: copy.headline, fontSize: fs(width, 0.052), fontWeight: "800", fontFamily: "Fraunces",
    color: "#FFFFFF", textAlign: "left", name: "Headline",
  }));
  if (copy.subheadline) {
    layers.push(textLayer({
      id: "sub", x: area.x, y: height - scrimH * 0.32, width: area.width * 0.7, height: scrimH * 0.2,
      text: copy.subheadline, fontSize: fs(width, 0.024), color: "#FFFFFFD9", name: "Subheadline",
    }));
  }
  layers.push(rectLayer({ id: "cta_bg", x: area.x, y: area.y + area.height - Math.round(height * 0.09), width: Math.round(area.width * 0.36), height: Math.round(height * 0.07), fill: colors.accent, cornerRadius: 999, name: "CTA background" }));
  layers.push(textLayer({
    id: "cta", x: area.x, y: area.y + area.height - Math.round(height * 0.083), width: Math.round(area.width * 0.36), height: Math.round(height * 0.055),
    text: copy.cta ?? "Shop now", fontSize: fs(width, 0.022), fontWeight: "700", textAlign: "center",
    color: readableTextColor(colors.accent), name: "CTA label",
  }));
  return layers;
}

function buildBoldSplit(o: ArchetypeOpts): CanvasLayer[] {
  const { width, height, area, copy, colors } = o;
  const topH = Math.round(height * 0.56);
  const layers: CanvasLayer[] = [
    rectLayer({ id: "top", x: 0, y: 0, width, height: topH, fill: colors.accent, name: "Top block" }),
    rectLayer({ id: "bottom", x: 0, y: topH, width, height: height - topH, fill: colors.background, name: "Bottom block" }),
  ];
  if (o.productImageUrl) {
    layers.push(imageLayer({ id: "product", x: Math.round(width * 0.1), y: topH + Math.round((height - topH) * 0.08), width: Math.round(width * 0.8), height: Math.round((height - topH) * 0.6), imageUrl: o.productImageUrl, objectFit: "contain", name: "Product" }));
  }
  layers.push(textLayer({
    id: "business", x: area.x, y: Math.round(topH * 0.14), width: area.width, height: Math.round(topH * 0.12),
    text: copy.business, fontSize: fs(width, 0.022), fontWeight: "700", textAlign: "center",
    color: readableTextColor(colors.accent), textTransform: "uppercase", letterSpacing: 2, name: "Business tag",
  }));
  layers.push(textLayer({
    id: "headline", x: area.x, y: Math.round(topH * 0.34), width: area.width, height: Math.round(topH * 0.5),
    text: copy.headline, fontSize: fs(width, 0.062), fontWeight: "800", fontFamily: "Fraunces", textAlign: "center",
    color: readableTextColor(colors.accent), name: "Headline",
  }));
  layers.push(rectLayer({ id: "cta_bg", x: 0, y: height - Math.round(height * 0.1), width, height: Math.round(height * 0.1), fill: colors.text ?? "#111111", name: "CTA bar" }));
  layers.push(textLayer({
    id: "cta", x: area.x, y: height - Math.round(height * 0.078), width: area.width, height: Math.round(height * 0.06),
    text: copy.cta ?? "Learn more", fontSize: fs(width, 0.026), fontWeight: "700", textAlign: "center",
    color: readableTextColor(colors.text ?? "#111111"), name: "CTA label",
  }));
  return layers;
}

function buildMinimalBadge(o: ArchetypeOpts): CanvasLayer[] {
  const { width, height, area, copy, colors } = o;
  const badgeSize = Math.round(Math.min(width, height) * 0.34);
  const layers: CanvasLayer[] = [
    rectLayer({ id: "bg", x: 0, y: 0, width, height, fill: colors.background, name: "Background" }),
    textLayer({
      id: "business", x: area.x, y: area.y, width: area.width, height: Math.round(height * 0.06),
      text: copy.business, fontSize: fs(width, 0.02), fontWeight: "600", color: colors.text ?? "#15120B",
      textTransform: "uppercase", letterSpacing: 3, name: "Business wordmark",
    }),
    ellipseLayer({
      id: "badge", x: (width - badgeSize) / 2, y: Math.round(height * 0.22), width: badgeSize, height: badgeSize,
      fill: colors.accent, name: "Badge",
    }),
    textLayer({
      id: "badge_label", x: (width - badgeSize) / 2, y: Math.round(height * 0.22) + badgeSize / 2 - Math.round(width * 0.03),
      width: badgeSize, height: Math.round(width * 0.06), text: (copy.cta ?? "New").split(" ")[0]!.toUpperCase(),
      fontSize: fs(width, 0.036), fontWeight: "800", textAlign: "center", color: readableTextColor(colors.accent),
      name: "Badge label",
    }),
    textLayer({
      id: "headline", x: area.x, y: Math.round(height * 0.62), width: area.width, height: Math.round(height * 0.16),
      text: copy.headline, fontSize: fs(width, 0.04), fontWeight: "700", fontFamily: "Fraunces", textAlign: "center",
      color: colors.text ?? "#15120B", name: "Headline",
    }),
    textLayer({
      id: "cta", x: area.x, y: area.y + area.height - Math.round(height * 0.07), width: area.width, height: Math.round(height * 0.05),
      text: copy.cta ?? "Explore", fontSize: fs(width, 0.024), fontWeight: "700", textAlign: "center",
      textDecoration: "underline", color: colors.accent, name: "CTA link",
    }),
  ];
  return layers;
}

function buildQuoteOverlay(o: ArchetypeOpts): CanvasLayer[] {
  const { width, height, area, copy, colors } = o;
  const layers: CanvasLayer[] = [];
  if (o.productImageUrl) {
    layers.push(imageLayer({ id: "bg", x: 0, y: 0, width, height, imageUrl: o.productImageUrl, name: "Background photo" }));
    layers.push(rectLayer({ id: "dim", x: 0, y: 0, width, height, fill: colors.background, opacity: 0.55, name: "Dim overlay" }));
  } else {
    layers.push(rectLayer({ id: "bg", x: 0, y: 0, width, height, fill: colors.background, name: "Background" }));
  }
  layers.push(textLayer({
    id: "glyph", x: area.x - Math.round(width * 0.02), y: Math.round(height * 0.08), width: Math.round(width * 0.3), height: Math.round(height * 0.3),
    text: "\u201C", fontSize: fs(width, 0.26), fontWeight: "800", fontFamily: "Fraunces", opacity: 0.22,
    color: colors.accent, name: "Quote glyph",
  }));
  layers.push(textLayer({
    id: "headline", x: area.x, y: Math.round(height * 0.32), width: area.width, height: Math.round(height * 0.32),
    text: copy.headline, fontSize: fs(width, 0.046), fontWeight: "600", fontFamily: "Fraunces", fontStyle: "italic",
    lineHeight: 1.25, color: readableTextColor(colors.background), name: "Headline (quote)",
  }));
  layers.push(textLayer({
    id: "attribution", x: area.x, y: Math.round(height * 0.68), width: area.width, height: Math.round(height * 0.06),
    text: `— ${copy.business}`, fontSize: fs(width, 0.022), fontWeight: "700", color: colors.accent, name: "Attribution",
  }));
  layers.push(rectLayer({
    id: "accent_corner", x: width - Math.round(width * 0.1), y: height - Math.round(width * 0.1),
    width: Math.round(width * 0.1), height: Math.round(width * 0.1), rotation: 45, fill: colors.accent, name: "Accent corner",
  }));
  layers.push(textLayer({
    id: "cta", x: area.x, y: area.y + area.height - Math.round(height * 0.05), width: area.width * 0.6, height: Math.round(height * 0.05),
    text: copy.cta ?? "Discover", fontSize: fs(width, 0.02), fontWeight: "700", color: readableTextColor(colors.background), name: "CTA",
  }));
  return layers;
}

function buildGridCarouselCard(o: ArchetypeOpts): CanvasLayer[] {
  const { width, height, area, copy, colors } = o;
  const layers: CanvasLayer[] = [
    rectLayer({ id: "bg", x: 0, y: 0, width, height, fill: colors.background, name: "Background" }),
  ];
  if (o.productImageUrl) {
    layers.push(imageLayer({ id: "product", x: area.x, y: area.y, width: area.width, height: Math.round(area.height * 0.46), imageUrl: o.productImageUrl, name: "Product" }));
  } else {
    layers.push(ellipseLayer({ id: "accent_circle", x: area.x, y: area.y, width: Math.round(width * 0.22), height: Math.round(width * 0.22), fill: colors.accent, name: "Accent circle" }));
  }
  if (copy.slideLabel) {
    layers.push(rectLayer({ id: "pill_bg", x: width - Math.round(width * 0.22), y: area.y, width: Math.round(width * 0.17), height: Math.round(height * 0.06), fill: colors.accent, cornerRadius: 999, name: "Slide pill" }));
    layers.push(textLayer({
      id: "pill_label", x: width - Math.round(width * 0.22), y: area.y + Math.round(height * 0.012), width: Math.round(width * 0.17), height: Math.round(height * 0.04),
      text: copy.slideLabel, fontSize: fs(width, 0.018), fontWeight: "700", textAlign: "center", color: readableTextColor(colors.accent), name: "Slide number",
    }));
  }
  const textTop = o.productImageUrl ? area.y + Math.round(area.height * 0.5) : area.y + Math.round(width * 0.28);
  layers.push(textLayer({
    id: "headline", x: area.x, y: textTop, width: area.width, height: Math.round(area.height * 0.22),
    text: copy.headline, fontSize: fs(width, 0.044), fontWeight: "800", fontFamily: "Fraunces",
    color: colors.text ?? "#15120B", name: "Headline",
  }));
  if (copy.subheadline) {
    layers.push(textLayer({
      id: "sub", x: area.x, y: textTop + Math.round(area.height * 0.24), width: area.width, height: Math.round(area.height * 0.14),
      text: copy.subheadline, fontSize: fs(width, 0.022), color: colors.text ? `${colors.text}CC` : "#15120BCC", name: "Subheadline",
    }));
  }
  layers.push(rectLayer({ id: "cta_bg", x: area.x, y: area.y + area.height - Math.round(height * 0.08), width: Math.round(area.width * 0.42), height: Math.round(height * 0.06), fill: colors.accent, cornerRadius: 999, name: "CTA background" }));
  layers.push(textLayer({
    id: "cta", x: area.x, y: area.y + area.height - Math.round(height * 0.073), width: Math.round(area.width * 0.42), height: Math.round(height * 0.045),
    text: copy.cta ?? "Swipe to shop", fontSize: fs(width, 0.02), fontWeight: "700", textAlign: "center", color: readableTextColor(colors.accent), name: "CTA label",
  }));
  return layers;
}

function buildUgcCaptionFrame(o: ArchetypeOpts): CanvasLayer[] {
  const { width, height, area, copy, colors } = o;
  const layers: CanvasLayer[] = [];
  if (o.productImageUrl) {
    layers.push(imageLayer({ id: "bg", x: 0, y: 0, width, height, imageUrl: o.productImageUrl, name: "Background photo" }));
  } else {
    layers.push(rectLayer({ id: "bg", x: 0, y: 0, width, height, fill: colors.background, name: "Background" }));
  }
  layers.push(rectLayer({ id: "handle_dot", x: area.x, y: area.y, width: Math.round(width * 0.03), height: Math.round(width * 0.03), fill: colors.accent, cornerRadius: 999, name: "Handle dot" }));
  layers.push(textLayer({
    id: "handle", x: area.x + Math.round(width * 0.05), y: area.y, width: area.width * 0.7, height: Math.round(width * 0.04),
    text: `@${copy.business.toLowerCase().replace(/\s+/g, "")}`, fontSize: fs(width, 0.03), fontWeight: "700", color: "#FFFFFF", name: "Handle",
  }));
  // Lower-third bold caption, white with a dark shadow — the real UGC/caption-app look,
  // kept legible over any photo without a solid scrim band.
  layers.push(textLayer({
    id: "headline", x: area.x, y: area.y + area.height - Math.round(height * 0.28), width: area.width, height: Math.round(height * 0.16),
    text: copy.headline, fontSize: fs(width, 0.058), fontWeight: "800", lineHeight: 1.1,
    color: "#FFFFFF", shadowColor: "#000000CC", shadowBlur: 10, shadowX: 0, shadowY: 2, name: "Caption",
  }));
  layers.push(rectLayer({
    id: "cta_bg", x: area.x, y: area.y + area.height - Math.round(height * 0.09), width: Math.round(area.width * 0.5), height: Math.round(height * 0.065),
    fill: colors.accent, cornerRadius: 999, name: "CTA sticker",
  }));
  layers.push(textLayer({
    id: "cta", x: area.x, y: area.y + area.height - Math.round(height * 0.082), width: Math.round(area.width * 0.5), height: Math.round(height * 0.05),
    text: copy.cta ?? "Try it yourself", fontSize: fs(width, 0.024), fontWeight: "700", textAlign: "center",
    color: readableTextColor(colors.accent), name: "CTA label",
  }));
  return layers;
}

const ARCHETYPE_BUILDERS: Record<AdArchetype, (o: ArchetypeOpts) => CanvasLayer[]> = {
  full_bleed_hero: buildFullBleedHero,
  bold_split: buildBoldSplit,
  minimal_badge: buildMinimalBadge,
  quote_overlay: buildQuoteOverlay,
  grid_carousel_card: buildGridCarouselCard,
  ugc_caption_frame: buildUgcCaptionFrame,
};

export function buildArchetypeLayers(archetype: AdArchetype, o: ArchetypeOpts): CanvasLayer[] {
  return ARCHETYPE_BUILDERS[archetype](o);
}

// ---------------------------------------------------------------------------
// Canvas assembly — one concept, one platform.
// ---------------------------------------------------------------------------

export type BuildAdConceptOpts = {
  format: AdFormat;
  platform: AdPlatformKey;
  spec: AdConceptSpec;
  conceptGroupId?: string;
};

/** Builds one real, fully editable CanvasDocument for one concept at one platform's own real
 * artboard size — re-laying the SAME archetype out at that size and safe zone, which is the
 * "intelligent per-platform resizing" the roadmap asks for: a real reflow, not a stretched
 * bitmap of a design built for a different shape. */
export function buildAdConceptCanvas(opts: BuildAdConceptOpts): CanvasDocument {
  const platform = AD_PLATFORM_SPECS[opts.platform];
  if (!platform.formats.includes(opts.format)) {
    throw new Error(`Platform "${opts.platform}" does not support the "${opts.format}" ad format.`);
  }
  const { width, height } = artboardSize(platform.designType);
  const area = safeZoneRectFor(opts.platform);
  const layers = buildArchetypeLayers(opts.spec.archetype, {
    width,
    height,
    area,
    copy: opts.spec.copy,
    colors: opts.spec.colors,
    productImageUrl: opts.spec.productImageUrl,
  });
  const adCreative: AdCreativeMeta = {
    format: opts.format,
    platform: opts.platform,
    archetype: opts.spec.archetype,
    conceptGroupId: opts.conceptGroupId,
    copy: opts.spec.copy,
    colors: opts.spec.colors,
    generatedAt: new Date().toISOString(),
  };
  const page = { id: newPageId(), name: platform.label, width, height, backgroundColor: opts.spec.colors.background, layers };
  return canvasDocumentSchema.parse({
    version: 2,
    width,
    height,
    backgroundColor: opts.spec.colors.background,
    layers,
    pages: [page],
    adCreative,
  });
}

/** Carousel: one CanvasDocument, one page per slide, the same archetype + visual system shared
 * across slides (pages already model "slides" for every other multi-page Studio document —
 * decks, magazines — so carousel reuses that instead of a second slide model). */
export function buildCarouselAdConcept(opts: {
  platform: AdPlatformKey;
  colors: AdConceptColors;
  productImageUrl?: string;
  slides: Pick<AdConceptCopy, "business" | "headline" | "subheadline" | "cta">[];
  conceptGroupId?: string;
}): CanvasDocument {
  const platform = AD_PLATFORM_SPECS[opts.platform];
  if (!platform.formats.includes("carousel")) {
    throw new Error(`Platform "${opts.platform}" does not support the carousel ad format.`);
  }
  if (!opts.slides.length) throw new Error("A carousel needs at least one slide.");
  const { width, height } = artboardSize(platform.designType);
  const area = safeZoneRectFor(opts.platform);
  const pages = opts.slides.map((slide, i) => {
    const layers = buildArchetypeLayers("grid_carousel_card", {
      width,
      height,
      area,
      colors: opts.colors,
      productImageUrl: opts.productImageUrl,
      copy: { ...slide, slideLabel: `${i + 1} / ${opts.slides.length}` },
    });
    return { id: newPageId(), name: `Slide ${i + 1}`, width, height, backgroundColor: opts.colors.background, layers };
  });
  const adCreative: AdCreativeMeta = {
    format: "carousel",
    platform: opts.platform,
    archetype: "grid_carousel_card",
    conceptGroupId: opts.conceptGroupId,
    // Representative only — a carousel has per-slide copy; the first slide's is kept here for
    // consistency with other formats' adCreative.copy, not because one slide stands for all.
    copy: opts.slides[0],
    colors: opts.colors,
    generatedAt: new Date().toISOString(),
  };
  return canvasDocumentSchema.parse({
    version: 2,
    width,
    height,
    backgroundColor: opts.colors.background,
    layers: pages[0]!.layers,
    pages,
    adCreative,
  });
}

/** Tags a canvas with per-layer entrance timing for the "motion" format, reusing the layer-
 * level `animationPreset`/`animationDelayMs` fields Studio's own preview + design-to-video
 * conversion already read — not a second animation system. Staggers headline -> subheadline
 * -> CTA so the motion reads as directed, not simultaneous. */
export function applyMotionTiming(canvas: CanvasDocument, opts: { stepMs?: number } = {}): CanvasDocument {
  const step = opts.stepMs ?? 220;
  const order = ["business", "badge", "badge_label", "glyph", "headline", "sub", "attribution", "cta_bg", "cta"];
  let delay = 0;
  const seen = new Set<string>();
  const page = canvas.pages[0]!;
  const layers = page.layers.map((layer) => {
    if (!order.includes(layer.id) || seen.has(layer.id)) return layer;
    seen.add(layer.id);
    const idx = order.indexOf(layer.id);
    const thisDelay = idx * step;
    delay = Math.max(delay, thisDelay);
    return { ...layer, animationPreset: layer.id.startsWith("cta") ? "pop" : "fade_up", animationDurationMs: 500, animationDelayMs: thisDelay } as CanvasLayer;
  });
  const adCreative: AdCreativeMeta = { ...(canvas.adCreative ?? { format: "motion" }), format: "motion" };
  return canvasDocumentSchema.parse({
    ...canvas,
    layers,
    pages: canvas.pages.map((p) => (p.id === page.id ? { ...p, layers } : p)),
    adCreative,
  });
}

// ---------------------------------------------------------------------------
// Brand Kit enforcement — real, reused, not reinvented.
// ---------------------------------------------------------------------------

export function enforceBrandKit(canvas: CanvasDocument, kit: BrandKitRow): CanvasDocument {
  const applied = applyBrandKitToCanvas(canvas, kit);
  const adCreative = canvas.adCreative ? { ...canvas.adCreative } : undefined;
  return adCreative ? canvasDocumentSchema.parse({ ...applied, adCreative }) : applied;
}

// ---------------------------------------------------------------------------
// Batch per-platform resizing (client-safe — no AI). The AI-assisted multi-concept generator,
// `generateDistinctAdConcepts()`, lives in lib/studio/ad-concepts-generate.ts instead of here:
// it reaches the shared Yandé gateway, which imports Next's "server-only" sentinel, and Next's
// bundler rejects that from reaching a Client Component's import graph even behind a
// conditional dynamic import — this file stays safe for the dev-only browser QA fixture to
// import its pure builders directly.
// ---------------------------------------------------------------------------

/** Re-lays out one already-generated (and possibly edited-copy) concept at other platforms'
 * own real sizes/safe zones. The real "intelligent resizing": same archetype + copy + colors,
 * correctly reflowed per platform, never a stretched bitmap. */
export function batchResizeAdConcept(spec: AdConceptSpec, format: AdFormat, platforms: AdPlatformKey[], conceptGroupId?: string): { platform: AdPlatformKey; canvas: CanvasDocument }[] {
  return platforms
    .filter((p) => AD_PLATFORM_SPECS[p].formats.includes(format))
    .map((platform) => ({ platform, canvas: buildAdConceptCanvas({ format, platform, spec, conceptGroupId }) }));
}

// ---------------------------------------------------------------------------
// Interactive format — real click action via the existing KCD translator + interaction
// capability. 3D / video formats — honest linking, see module doc.
// ---------------------------------------------------------------------------

export type InteractiveAdResult = { document: KcdDocument; warnings: string[] };

/** Translates a static ad concept into a real KCD document and attaches a real, validated
 * click -> open-url interaction on its CTA layer — rendered by Builder's own native primitive
 * engine (parallax/motion/interaction all already real there), never a second renderer. */
export function buildInteractiveAdDocument(canvas: CanvasDocument, opts: { url: string; newTab?: boolean; ctaLayerId?: string; title?: string }): InteractiveAdResult {
  const result: KcdFromCanvasResult = kcdFromCanvasDocument(canvas, { title: opts.title ?? "Interactive ad" });
  const ctaLayerId = opts.ctaLayerId ?? "cta";
  const nodeId = result.layerNodeIds[ctaLayerId];
  if (!nodeId) {
    return { document: result.document, warnings: [...result.warnings, `No translated CTA layer "${ctaLayerId}" was found — the document has no click interaction attached.`] };
  }
  const action = interactionActionSchema.parse({ version: 1, trigger: "click", action: "open-url", url: opts.url, newTab: opts.newTab ?? false });
  const node = result.document.nodes[nodeId]!;
  const document: KcdDocument = { ...result.document, nodes: { ...result.document.nodes, [nodeId]: { ...node, interactionAction: action } } };
  return { document, warnings: result.warnings };
}

/** Pairs an ad concept's campaign record with an existing, real immersive-space document —
 * the "3d" ad format references the real 3D engine's own content, it does not flatten a scene
 * into a static image or spin up a second 3D pipeline. See module doc for why this module does
 * not itself author new 3D scenes. */
export function attachSpaceReferenceToAdConcept(canvas: CanvasDocument, spaceDocumentId: string): CanvasDocument {
  const adCreative: AdCreativeMeta = { ...(canvas.adCreative ?? { format: "3d" }), format: "3d", spaceDocumentId };
  return canvasDocumentSchema.parse({ ...canvas, adCreative });
}

// ---------------------------------------------------------------------------
// Marketplace: a saved archetype + starter copy/colors as a reusable "ad_template"
// listing (roadmap §9: an ad template is an Asset, never an Aesthetic). Reuses the exact
// payload-kind mechanism lib/studio/creative-assets-marketplace.ts already built for
// motion_preset/component — a third kind, not a third mechanism.
// ---------------------------------------------------------------------------

/** Which ad formats a template can honestly be published FROM: one archetype + one set of
 * starter copy/colors transfers cleanly to another business. Carousel (per-slide copy),
 * interactive (a destination URL that's specific to one business) and 3d (references one
 * specific immersive-space document) don't — publishing those as a reusable template would
 * either lose real information or carry over something that isn't actually reusable. */
export const AD_TEMPLATE_PUBLISHABLE_FORMATS = ["static", "motion", "ugc", "print", "outdoor"] as const satisfies readonly AdFormat[];

export const adTemplatePayloadSchema = z.strictObject({
  version: z.literal(1),
  name: z.string().trim().min(1).max(80),
  format: z.enum(AD_FORMATS),
  archetype: z.enum(AD_ARCHETYPES),
  /** Starter copy — a buyer's own business name/headline replace these at apply time; kept
   * here only as a filled-in example so the listing preview shows real text, not placeholders. */
  suggestedCopy: z.object({
    headline: z.string().trim().min(1).max(120),
    subheadline: z.string().trim().max(200).optional(),
    cta: z.string().trim().max(40).optional(),
  }),
  suggestedColors: z.object({
    background: z.string().trim().max(40),
    accent: z.string().trim().max(40),
    text: z.string().trim().max(40).optional(),
  }),
});
export type AdTemplatePayload = z.infer<typeof adTemplatePayloadSchema>;

/** Builds a publishable template from one of the seller's own already-generated ad concepts —
 * reads the real generation inputs lib/studio/canvas-document.ts's `adCreative.copy`/`colors`
 * carry alongside the rendered layers, never reverse-parses layer text. Returns an error string
 * (not a thrown exception — this runs on a publish form, which needs to show *why*) when the
 * canvas isn't eligible. */
export function adTemplateFromCanvas(canvas: CanvasDocument, name: string): { ok: true; payload: AdTemplatePayload } | { ok: false; error: string } {
  const meta = canvas.adCreative;
  if (!meta) return { ok: false, error: "This design wasn't generated by Advertising & Campaign Studio — nothing to save as a template." };
  if (!(AD_TEMPLATE_PUBLISHABLE_FORMATS as readonly string[]).includes(meta.format)) {
    return { ok: false, error: `A "${meta.format}" concept can't be published as a reusable template (per-business destination or per-slide copy doesn't transfer to another business).` };
  }
  if (!meta.archetype || !(AD_ARCHETYPES as readonly string[]).includes(meta.archetype)) {
    return { ok: false, error: "This design has no recognized archetype to save." };
  }
  if (!meta.copy || !meta.colors) {
    return { ok: false, error: "This design is missing its original generation inputs — regenerate it with a current version of Advertising & Campaign Studio first." };
  }
  const payload: AdTemplatePayload = {
    version: 1,
    name: name.trim().slice(0, 80) || "Ad template",
    format: meta.format,
    archetype: meta.archetype as AdArchetype,
    suggestedCopy: { headline: meta.copy.headline, subheadline: meta.copy.subheadline, cta: meta.copy.cta },
    suggestedColors: meta.colors,
  };
  const parsed = adTemplatePayloadSchema.safeParse(payload);
  if (!parsed.success) return { ok: false, error: "This design's saved inputs don't form a valid template." };
  return { ok: true, payload: parsed.data };
}

/** The real consumption path for an acquired ad_template: turns its saved archetype + starter
 * copy/colors into a concrete AdConceptSpec the buyer's own business name/product photo/brand
 * colors can immediately override — the same spec shape generateDistinctAdConcepts()'s own
 * output already uses, so Generate Ads needs no special "from template" code path downstream of
 * this function. */
export function adConceptSpecFromTemplate(template: AdTemplatePayload, opts: { businessName: string; productImageUrl?: string; colors?: AdConceptColors }): AdConceptSpec {
  return {
    archetype: template.archetype,
    copy: {
      business: opts.businessName,
      headline: template.suggestedCopy.headline,
      subheadline: template.suggestedCopy.subheadline,
      cta: template.suggestedCopy.cta,
    },
    colors: opts.colors ?? template.suggestedColors,
    productImageUrl: opts.productImageUrl,
  };
}
