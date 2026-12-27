import { z } from "zod";
import {
  artboardSize,
  canvasDocumentSchema,
  newLayerId,
  newPageId,
  type CanvasDocument,
  type CanvasLayer,
  type CanvasPage,
} from "@/lib/studio/canvas-document";

/**
 * Studio — AI-generated editable magazines and catalogs (Studio D's last
 * open category: "magazines, catalogs and editorial publications",
 * docs/KEBU_COMPLETION_REGISTRY.md §25/§27).
 *
 * Same honest-scoping discipline as the deck/video/moodboard generators:
 * Kebu has no image-generation provider, so this never fabricates cover
 * photography, product shots, or features a product doesn't have.
 *
 * Two real, distinct outputs, both built as one multi-page `magazine`
 * design (reusing the exact multi-page canvas-document model the deck
 * generator already proved):
 *
 * - "editorial": a cover + text spreads from a prompt, using the owner's
 *   own already-uploaded photos as real tiles if supplied (never new
 *   ones) — the same `ownerImageUrls` pattern the moodboard generator
 *   already uses.
 * - "catalog": a cover + real product-grid pages built from the owner's
 *   own supplied product list (name/price/photo) — the AI writes only the
 *   cover headline and a short section intro; it is explicitly forbidden
 *   from inventing a product, price, feature or fact not in that list.
 *   Products are supplied directly in the brief (e.g. from the owner's
 *   already-loaded, already-authorized product list) rather than fetched
 *   here by project id, so this function does no new cross-table
 *   ownership/authorization work of its own — the existing product
 *   listing API the owner already uses is the trust boundary.
 */

const MAX_OWNER_IMAGES = 6;
const MAX_PRODUCTS = 24;
const PRODUCTS_PER_PAGE = 6;

const urlOrPath = z.union([
  z.string().trim().url().max(500),
  z.string().trim().max(500).regex(/^\/[a-zA-Z0-9._\-/]+$/),
]);

const catalogProductSchema = z.object({
  name: z.string().trim().min(1).max(120),
  priceLabel: z.string().trim().max(60).optional(),
  imageUrl: urlOrPath.optional(),
});

export type CatalogProduct = z.infer<typeof catalogProductSchema>;

export const studioMagazineBriefSchema = z
  .object({
    kind: z.enum(["editorial", "catalog"]).optional().default("editorial"),
    prompt: z.string().trim().min(8).max(800),
    businessName: z.string().trim().max(120).optional().default(""),
    primaryColor: z.string().trim().max(40).optional(),
    accentColor: z.string().trim().max(40).optional(),
    backgroundColor: z.string().trim().max(40).optional(),
    /** Editorial only — requested spread count; thin briefs may return fewer. */
    pageCount: z.number().int().min(3).max(10).optional().default(5),
    /** Editorial only — the owner's own already-uploaded images (never fabricated). */
    ownerImageUrls: z.array(urlOrPath).max(MAX_OWNER_IMAGES).optional(),
    /** Catalog only — the owner's own real products; required for catalog mode. */
    products: z.array(catalogProductSchema).max(MAX_PRODUCTS).optional(),
  })
  .refine((v) => v.kind !== "catalog" || (v.products?.length ?? 0) >= 1, {
    message: "A catalog needs at least one product.",
    path: ["products"],
  });

export type StudioMagazineBrief = z.infer<typeof studioMagazineBriefSchema>;

function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end < start) return null;
  try {
    return JSON.parse(trimmed.slice(start, end + 1));
  } catch {
    return null;
  }
}

function sentencesFromPrompt(prompt: string, max: number): string[] {
  const parts = prompt
    .split(/(?<=[.!?])\s+|\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  const out = (parts.length > 0 ? parts : [prompt.trim()]).slice(0, max).map((p) => p.slice(0, 180));
  return out.length > 0 ? out : [prompt.trim().slice(0, 180)];
}

const editorialSpreadSchema = z.object({
  heading: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(600),
});
const aiEditorialSchema = z.object({
  title: z.string().trim().min(1).max(120),
  coverHeadline: z.string().trim().min(1).max(120),
  coverSubhead: z.string().trim().max(200).optional().default(""),
  spreads: z.array(editorialSpreadSchema).min(2).max(8),
});
export type AiEditorialContent = z.infer<typeof aiEditorialSchema>;

const aiCatalogSchema = z.object({
  title: z.string().trim().min(1).max(120),
  coverHeadline: z.string().trim().min(1).max(120),
  sectionIntro: z.string().trim().min(1).max(400),
});
export type AiCatalogContent = z.infer<typeof aiCatalogSchema>;

function coverPage(opts: { width: number; height: number; bg: string; accent: string; title: string; headline: string; subhead?: string }): CanvasPage {
  const layers: CanvasLayer[] = [
    { id: newLayerId(), type: "rect", name: "Cover accent", x: 0, y: 0, width: opts.width, height: 16, rotation: 0, opacity: 1, locked: false, fill: opts.accent },
    { id: newLayerId(), type: "text", name: "Masthead", x: 48, y: 60, width: opts.width - 96, height: 40, rotation: 0, opacity: 1, locked: false, text: opts.title.toUpperCase(), fontSize: 20, fontFamily: "system-ui", fontWeight: "700", color: "#FFFFFFAA", textAlign: "left", letterSpacing: 2 },
    { id: newLayerId(), type: "text", name: "Cover headline", x: 48, y: opts.height * 0.38, width: opts.width - 96, height: opts.height * 0.3, rotation: 0, opacity: 1, locked: false, text: opts.headline, fontSize: 56, fontFamily: "Fraunces", fontWeight: "700", color: "#FFFFFF", textAlign: "left" },
  ];
  if (opts.subhead) {
    layers.push({ id: newLayerId(), type: "text", name: "Cover subhead", x: 48, y: opts.height * 0.7, width: opts.width - 96, height: 80, rotation: 0, opacity: 1, locked: false, text: opts.subhead, fontSize: 22, fontFamily: "system-ui", fontWeight: "400", color: "#FFFFFFCC", textAlign: "left" });
  }
  return { id: newPageId(), name: "Cover", width: opts.width, height: opts.height, backgroundColor: opts.bg, layers };
}

function editorialSpreadPage(opts: { width: number; height: number; accent: string; spread: { heading: string; body: string }; index: number; total: number; imageUrl?: string }): CanvasPage {
  const hasImage = Boolean(opts.imageUrl);
  const layers: CanvasLayer[] = [
    { id: newLayerId(), type: "rect", name: "Accent rule", x: 48, y: 60, width: 96, height: 6, rotation: 0, opacity: 1, locked: false, fill: opts.accent, cornerRadius: 3 },
    { id: newLayerId(), type: "text", name: "Spread heading", x: 48, y: 84, width: hasImage ? opts.width * 0.5 - 72 : opts.width - 96, height: 100, rotation: 0, opacity: 1, locked: false, text: opts.spread.heading, fontSize: 36, fontFamily: "Fraunces", fontWeight: "700", color: "#111111", textAlign: "left" },
    { id: newLayerId(), type: "text", name: "Spread body", x: 48, y: 200, width: hasImage ? opts.width * 0.5 - 72 : opts.width - 96, height: opts.height - 280, rotation: 0, opacity: 1, locked: false, text: opts.spread.body, fontSize: 18, fontFamily: "system-ui", fontWeight: "400", color: "#222222", textAlign: "left", lineHeight: 1.6 },
    { id: newLayerId(), type: "text", name: "Page number", x: opts.width - 100, y: opts.height - 48, width: 60, height: 24, rotation: 0, opacity: 1, locked: false, text: `${opts.index + 1} / ${opts.total}`, fontSize: 12, fontFamily: "system-ui", fontWeight: "600", color: "#999999", textAlign: "right" },
  ];
  if (opts.imageUrl) {
    layers.push({ id: newLayerId(), type: "image", name: "Reference photo", x: opts.width * 0.52, y: 84, width: opts.width * 0.48 - 48, height: opts.height - 168, rotation: 0, opacity: 1, locked: false, imageUrl: opts.imageUrl, objectFit: "cover", cornerRadius: 10 });
  }
  return { id: newPageId(), name: opts.spread.heading.slice(0, 40), width: opts.width, height: opts.height, backgroundColor: "#FFFFFF", layers };
}

function productTile(opts: { x: number; y: number; width: number; height: number; product: CatalogProduct }): CanvasLayer[] {
  const layers: CanvasLayer[] = [
    { id: newLayerId(), type: "rect", name: "Product card", x: opts.x, y: opts.y, width: opts.width, height: opts.height, rotation: 0, opacity: 1, locked: false, fill: "#F8F4EF", cornerRadius: 12 },
  ];
  const imageHeight = Math.round(opts.height * 0.68);
  if (opts.product.imageUrl) {
    layers.push({ id: newLayerId(), type: "image", name: `Product photo — ${opts.product.name}`, x: opts.x + 12, y: opts.y + 12, width: opts.width - 24, height: imageHeight - 12, rotation: 0, opacity: 1, locked: false, imageUrl: opts.product.imageUrl, objectFit: "cover", cornerRadius: 8 });
  } else {
    layers.push({ id: newLayerId(), type: "rect", name: "No photo placeholder", x: opts.x + 12, y: opts.y + 12, width: opts.width - 24, height: imageHeight - 12, rotation: 0, opacity: 1, locked: false, fill: "#E7E0D6", cornerRadius: 8 });
  }
  layers.push({ id: newLayerId(), type: "text", name: `Product name — ${opts.product.name}`, x: opts.x + 16, y: opts.y + imageHeight + 8, width: opts.width - 32, height: 28, rotation: 0, opacity: 1, locked: false, text: opts.product.name, fontSize: 16, fontFamily: "system-ui", fontWeight: "700", color: "#111111", textAlign: "left" });
  if (opts.product.priceLabel) {
    layers.push({ id: newLayerId(), type: "text", name: "Product price", x: opts.x + 16, y: opts.y + imageHeight + 34, width: opts.width - 32, height: 24, rotation: 0, opacity: 1, locked: false, text: opts.product.priceLabel, fontSize: 14, fontFamily: "system-ui", fontWeight: "600", color: "#555555", textAlign: "left" });
  }
  return layers;
}

function catalogGridPage(opts: { width: number; height: number; products: CatalogProduct[]; pageIndex: number; totalPages: number }): CanvasPage {
  const cols = 2;
  const margin = 48;
  const gap = 24;
  const colWidth = (opts.width - margin * 2 - gap * (cols - 1)) / cols;
  const rowHeight = 452;
  const layers: CanvasLayer[] = [];
  opts.products.forEach((product, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    layers.push(...productTile({ x: margin + col * (colWidth + gap), y: margin + row * (rowHeight + gap), width: colWidth, height: rowHeight, product }));
  });
  layers.push({ id: newLayerId(), type: "text", name: "Page number", x: opts.width - 100, y: opts.height - 40, width: 60, height: 20, rotation: 0, opacity: 1, locked: false, text: `${opts.pageIndex + 1} / ${opts.totalPages}`, fontSize: 12, fontFamily: "system-ui", fontWeight: "600", color: "#999999", textAlign: "right" });
  return { id: newPageId(), name: `Catalog ${opts.pageIndex + 1}`, width: opts.width, height: opts.height, backgroundColor: "#FFFFFF", layers };
}

function editorialCanvas(opts: { content: AiEditorialContent; businessName: string; backgroundColor?: string; accentColor?: string; ownerImageUrls: string[] }): CanvasDocument {
  const { width, height } = artboardSize("magazine");
  const bg = opts.backgroundColor ?? "#1C1A45";
  const accent = opts.accentColor ?? "#E05A2B";
  const pages: CanvasPage[] = [
    coverPage({ width, height, bg, accent, title: opts.businessName || opts.content.title, headline: opts.content.coverHeadline, subhead: opts.content.coverSubhead }),
    ...opts.content.spreads.map((spread, i) =>
      editorialSpreadPage({ width, height, accent, spread, index: i, total: opts.content.spreads.length, imageUrl: opts.ownerImageUrls[i] }),
    ),
  ];
  return canvasDocumentSchema.parse({ version: 2, width, height, backgroundColor: pages[0]!.backgroundColor, layers: pages[0]!.layers, pages });
}

function catalogCanvas(opts: { content: AiCatalogContent; businessName: string; backgroundColor?: string; accentColor?: string; products: CatalogProduct[] }): CanvasDocument {
  const { width, height } = artboardSize("magazine");
  const bg = opts.backgroundColor ?? "#1C1A45";
  const accent = opts.accentColor ?? "#E05A2B";
  const cover = coverPage({ width, height, bg, accent, title: opts.businessName || opts.content.title, headline: opts.content.coverHeadline, subhead: opts.content.sectionIntro });
  const gridPages: CanvasPage[] = [];
  for (let i = 0; i < opts.products.length; i += PRODUCTS_PER_PAGE) {
    gridPages.push(catalogGridPage({ width, height, products: opts.products.slice(i, i + PRODUCTS_PER_PAGE), pageIndex: gridPages.length, totalPages: Math.ceil(opts.products.length / PRODUCTS_PER_PAGE) }));
  }
  const pages = [cover, ...gridPages];
  return canvasDocumentSchema.parse({ version: 2, width, height, backgroundColor: pages[0]!.backgroundColor, layers: pages[0]!.layers, pages });
}

export type StudioGeneratedMagazine = { title: string; canvas: CanvasDocument };

/** Deterministic magazine/catalog when AI is off or fails — always real, editable, multi-page, never fabricated. */
export function fallbackStudioMagazinePack(brief: StudioMagazineBrief): {
  title: string;
  canvas: CanvasDocument;
  usedAi: false;
  fallback: true;
} {
  const business = brief.businessName.trim() || "My business";
  if (brief.kind === "catalog") {
    const products = brief.products ?? [];
    const content: AiCatalogContent = {
      title: business,
      coverHeadline: business,
      sectionIntro: sentencesFromPrompt(brief.prompt, 1)[0]!,
    };
    return {
      title: business,
      canvas: catalogCanvas({ content, businessName: business, backgroundColor: brief.backgroundColor, accentColor: brief.accentColor, products }),
      usedAi: false,
      fallback: true,
    };
  }
  const lines = sentencesFromPrompt(brief.prompt, 4);
  const content: AiEditorialContent = {
    title: business,
    coverHeadline: lines[0] ?? business,
    coverSubhead: "Edit this cover with your own words.",
    spreads: [
      { heading: "The idea", body: lines[1] ?? "Add your own story here." },
      { heading: "What's next", body: "Edit every page, add your own photos, and reorder spreads from the page rail." },
    ],
  };
  return {
    title: business,
    canvas: editorialCanvas({ content, businessName: business, backgroundColor: brief.backgroundColor, accentColor: brief.accentColor, ownerImageUrls: brief.ownerImageUrls ?? [] }),
    usedAi: false,
    fallback: true,
  };
}

/**
 * Prompt -> one editable, multi-page magazine or catalog. Honest fallback
 * when ANTHROPIC_API_KEY is missing, the model's structured output fails
 * validation, or the call errors.
 */
export async function generateStudioMagazineWithAi(
  brief: StudioMagazineBrief,
  userId: string | null = null,
): Promise<
  | { ok: true; title: string; canvas: CanvasDocument; usedAi: boolean; fallback?: boolean }
  | { ok: false; error: string }
> {
  const parsed = studioMagazineBriefSchema.safeParse(brief);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the magazine brief." };
  }
  const input = parsed.data;

  if (!process.env.ANTHROPIC_API_KEY?.trim()) {
    const fb = fallbackStudioMagazinePack(input);
    return { ok: true, title: fb.title, canvas: fb.canvas, usedAi: false, fallback: true };
  }

  try {
    const { yandeChat } = await import("@/lib/yande/gateway");

    if (input.kind === "catalog") {
      const products = input.products ?? [];
      const system = `You are Yande in Kebu Studio. Write cover copy for a product catalog as JSON only.
Return ONLY JSON: { "title": string, "coverHeadline": string, "sectionIntro": (one short paragraph introducing the collection) }.
You are given the exact real product list below. NEVER invent a product, price, feature, material or claim beyond what the brief and this list state. The section intro must only describe the collection in general terms the list actually supports.
No HTML, no markdown.`;
      const userPrompt = `Catalog brief:
${input.prompt}
Business/project name: ${input.businessName || "(infer a short, generic title)"}
Real products (use only these facts — do not add to them):
${products.map((p) => `- ${p.name}${p.priceLabel ? ` (${p.priceLabel})` : ""}`).join("\n")}`;
      const response = await yandeChat({ feature: "studio_magazine_generate", userId, maxTokens: 1024, requireComplete: true, systemPrompt: system, userMessage: userPrompt });
      const raw = extractJson(response.reply);
      const content = aiCatalogSchema.safeParse(raw);
      if (!content.success) {
        const fb = fallbackStudioMagazinePack(input);
        return { ok: true, title: fb.title, canvas: fb.canvas, usedAi: false, fallback: true };
      }
      const canvas = catalogCanvas({ content: content.data, businessName: input.businessName || content.data.title, backgroundColor: input.backgroundColor, accentColor: input.accentColor, products });
      return { ok: true, title: content.data.title.slice(0, 120), canvas, usedAi: true };
    }

    const system = `You are Yande in Kebu Studio. Generate an editable magazine/editorial outline as JSON only.
Return ONLY JSON: { "title": string, "coverHeadline": string, "coverSubhead": string, "spreads": [ { "heading", "body" (one short paragraph) } ] (2-8 spreads) }.
Never invent specific facts, numbers, dates, named clients or testimonials the brief does not support — write generic, honest copy the owner can edit instead. These are editorial text spreads only — never describe or imply that photography exists beyond what the brief itself supplies.
No HTML, no markdown, no image URLs.
Return ${input.pageCount - 1} spreads (the cover is separate) unless the brief is too thin to support that many.`;
    const userPrompt = `Magazine brief:
${input.prompt}
Business/project name: ${input.businessName || "(infer a short, generic title from the brief)"}
Requested spread count: ${input.pageCount - 1}`;
    const response = await yandeChat({ feature: "studio_magazine_generate", userId, maxTokens: 2048, requireComplete: true, systemPrompt: system, userMessage: userPrompt });
    const raw = extractJson(response.reply);
    const content = aiEditorialSchema.safeParse(raw);
    if (!content.success) {
      const fb = fallbackStudioMagazinePack(input);
      return { ok: true, title: fb.title, canvas: fb.canvas, usedAi: false, fallback: true };
    }
    const canvas = editorialCanvas({ content: content.data, businessName: input.businessName || content.data.title, backgroundColor: input.backgroundColor, accentColor: input.accentColor, ownerImageUrls: input.ownerImageUrls ?? [] });
    return { ok: true, title: content.data.title.slice(0, 120), canvas, usedAi: true };
  } catch {
    const fb = fallbackStudioMagazinePack(input);
    return { ok: true, title: fb.title, canvas: fb.canvas, usedAi: false, fallback: true };
  }
}
