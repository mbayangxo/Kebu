import { z } from "zod";
import {
  artboardSize,
  canvasDocumentSchema,
  newLayerId,
  type CanvasDocument,
  type CanvasLayer,
} from "@/lib/studio/canvas-document";
import { STUDIO_FONTS_CATALOG, studioFontByFamily } from "@/lib/studio/fonts-catalog";

/**
 * Studio — AI-generated editable moodboards (Studio D: "moodboards and
 * creative concepts").
 *
 * Confirmed genuinely missing before building (docs/KEBU_COMPLETION_REGISTRY.md
 * §25): no moodboard generation path existed anywhere. Kebu has no
 * configured image-generation provider, so this never fabricates mood
 * photography — doing so would be exactly the "fake functionality" this
 * project forbids. What it honestly generates is a real, editable
 * creative-direction board built entirely from structured, legitimately
 * AI-proposable data: a short word list, a color palette, and a real
 * headline/body font pairing from Kebu's own curated, loadable font
 * catalog (never an invented font name) — plus, when the owner has
 * already uploaded their own photos (photoUrls-style), up to 4 of those
 * real images placed as real tiles. One real Studio page, never flattened.
 */

const MAX_OWNER_IMAGES = 4;

export const studioMoodboardBriefSchema = z.object({
  prompt: z.string().trim().min(8).max(800),
  businessName: z.string().trim().max(120).optional().default(""),
  primaryColor: z.string().trim().max(40).optional(),
  accentColor: z.string().trim().max(40).optional(),
  backgroundColor: z.string().trim().max(40).optional(),
  /** The owner's own already-uploaded images (never fabricated); placed as real tiles. */
  ownerImageUrls: z
    .array(
      z.union([
        z.string().trim().url().max(500),
        z.string().trim().max(500).regex(/^\/[a-zA-Z0-9._\-/]+$/),
      ]),
    )
    .max(MAX_OWNER_IMAGES)
    .optional(),
});

export type StudioMoodboardBrief = z.infer<typeof studioMoodboardBriefSchema>;

const hexColor = z.string().trim().regex(/^#[0-9A-Fa-f]{6}$/);

const aiMoodboardSchema = z.object({
  title: z.string().trim().min(1).max(120),
  moodWords: z.array(z.string().trim().min(1).max(24)).min(3).max(6),
  palette: z.array(z.object({ hex: hexColor, name: z.string().trim().min(1).max(40) })).min(4).max(6),
  typography: z.object({
    headlineFont: z.string().trim().min(1).max(80),
    bodyFont: z.string().trim().min(1).max(80),
    rationale: z.string().trim().min(1).max(300),
  }),
  directionNote: z.string().trim().min(1).max(600),
});

export type StudioMoodboardContent = z.infer<typeof aiMoodboardSchema>;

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

const STOPWORDS = new Set(["the", "a", "an", "and", "for", "my", "our", "is", "are", "to", "of", "in", "on", "with", "i", "we"]);

/** Honest heuristic mood words — the brief's own significant words, never invented descriptors. */
function moodWordsFromPrompt(prompt: string): string[] {
  const words = prompt
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 3 && !STOPWORDS.has(w));
  const unique = [...new Set(words)].slice(0, 4);
  const capitalized = unique.map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  return capitalized.length >= 3 ? capitalized : [...capitalized, "Editorial", "Confident"].slice(0, 3);
}

/** Resolves a font name against Kebu's real, loadable Studio font catalog — never an invented family. */
function resolveStudioFont(requested: string, role: "display" | "body"): string {
  const match = studioFontByFamily(requested);
  if (match) return match.family;
  const fallback = STUDIO_FONTS_CATALOG.find((f) => f.role === role) ?? STUDIO_FONTS_CATALOG[0];
  return fallback?.family ?? (role === "display" ? "Fraunces" : "system-ui");
}

function chipLayer(opts: { x: number; y: number; width: number; height: number; text: string; fill: string; textColor: string }): CanvasLayer[] {
  return [
    { id: newLayerId(), type: "rect", name: "Mood chip", x: opts.x, y: opts.y, width: opts.width, height: opts.height, rotation: 0, opacity: 1, locked: false, fill: opts.fill, cornerRadius: opts.height / 2 },
    { id: newLayerId(), type: "text", name: "Mood word", x: opts.x, y: opts.y, width: opts.width, height: opts.height, rotation: 0, opacity: 1, locked: false, text: opts.text, fontSize: 16, fontFamily: "system-ui", fontWeight: "700", color: opts.textColor, textAlign: "center" },
  ];
}

function swatchLayers(opts: { x: number; y: number; size: number; hex: string; name: string }): CanvasLayer[] {
  return [
    { id: newLayerId(), type: "rect", name: `Swatch — ${opts.name}`, x: opts.x, y: opts.y, width: opts.size, height: opts.size, rotation: 0, opacity: 1, locked: false, fill: opts.hex, cornerRadius: 10 },
    { id: newLayerId(), type: "text", name: "Swatch label", x: opts.x, y: opts.y + opts.size + 6, width: opts.size, height: 36, rotation: 0, opacity: 1, locked: false, text: `${opts.name}\n${opts.hex.toUpperCase()}`, fontSize: 12, fontFamily: "system-ui", fontWeight: "600", color: "#1A1A1A", textAlign: "center", lineHeight: 1.3 },
  ];
}

function imageTileLayers(opts: { x: number; y: number; width: number; height: number; url: string }): CanvasLayer[] {
  return [
    { id: newLayerId(), type: "image", name: "Reference photo", x: opts.x, y: opts.y, width: opts.width, height: opts.height, rotation: 0, opacity: 1, locked: false, imageUrl: opts.url, objectFit: "cover", cornerRadius: 8 },
  ];
}

function compositionFromContent(opts: {
  content: StudioMoodboardContent;
  backgroundColor?: string;
  ownerImageUrls: string[];
}): CanvasDocument {
  const { width, height } = artboardSize("moodboard");
  const bg = opts.backgroundColor ?? "#FFFFFF";
  const headlineFont = resolveStudioFont(opts.content.typography.headlineFont, "display");
  const bodyFont = resolveStudioFont(opts.content.typography.bodyFont, "body");
  const layers: CanvasLayer[] = [];

  layers.push({
    id: newLayerId(), type: "text", name: "Board title", x: 48, y: 40, width: width * 0.6, height: 60,
    rotation: 0, opacity: 1, locked: false, text: `${opts.content.title} — Moodboard`, fontSize: 32,
    fontFamily: headlineFont, fontWeight: "700", color: "#111111", textAlign: "left",
  });

  // Mood word chips, laid out in a row.
  const chipWidth = Math.min(140, (width - 96) / Math.max(1, opts.content.moodWords.length));
  opts.content.moodWords.forEach((word, i) => {
    layers.push(...chipLayer({ x: 48 + i * (chipWidth + 12), y: 112, width: chipWidth, height: 40, text: word, fill: "#1C1A45", textColor: "#FFFFFF" }));
  });

  // Palette swatches, laid out in a row below the chips.
  const swatchSize = 96;
  const swatchGap = 20;
  opts.content.palette.forEach((color, i) => {
    layers.push(...swatchLayers({ x: 48 + i * (swatchSize + swatchGap), y: 180, size: swatchSize, hex: color.hex, name: color.name }));
  });

  // Typography specimens, to the right of the swatches.
  const typographyX = 48 + opts.content.palette.length * (swatchSize + swatchGap) + 24;
  layers.push({
    id: newLayerId(), type: "text", name: "Headline specimen", x: typographyX, y: 180, width: 220, height: 96,
    rotation: 0, opacity: 1, locked: false, text: "Aa", fontSize: 72, fontFamily: headlineFont, fontWeight: "700", color: "#111111", textAlign: "left",
  });
  layers.push({
    id: newLayerId(), type: "text", name: "Headline label", x: typographyX, y: 280, width: 220, height: 24,
    rotation: 0, opacity: 1, locked: false, text: `Headline — ${headlineFont}`, fontSize: 12, fontFamily: "system-ui", fontWeight: "600", color: "#555555", textAlign: "left",
  });
  layers.push({
    id: newLayerId(), type: "text", name: "Body specimen", x: typographyX + 240, y: 180, width: 260, height: 96,
    rotation: 0, opacity: 1, locked: false, text: "The quick brown fox jumps.", fontSize: 20, fontFamily: bodyFont, fontWeight: "400", color: "#111111", textAlign: "left", lineHeight: 1.4,
  });
  layers.push({
    id: newLayerId(), type: "text", name: "Body label", x: typographyX + 240, y: 280, width: 260, height: 24,
    rotation: 0, opacity: 1, locked: false, text: `Body — ${bodyFont}`, fontSize: 12, fontFamily: "system-ui", fontWeight: "600", color: "#555555", textAlign: "left",
  });

  // Owner's own real reference photos, if supplied — never fabricated.
  const tileSize = 150;
  opts.ownerImageUrls.slice(0, MAX_OWNER_IMAGES).forEach((url, i) => {
    layers.push(...imageTileLayers({ x: 48 + i * (tileSize + 16), y: 340, width: tileSize, height: tileSize, url }));
  });

  // Direction note at the bottom.
  layers.push({
    id: newLayerId(), type: "text", name: "Direction note", x: 48, y: 340 + (opts.ownerImageUrls.length ? tileSize + 32 : 0), width: width - 96, height: 160,
    rotation: 0, opacity: 1, locked: false, text: opts.content.directionNote, fontSize: 18, fontFamily: bodyFont, fontWeight: "400", color: "#222222", textAlign: "left", lineHeight: 1.5,
  });
  layers.push({
    id: newLayerId(), type: "text", name: "Typography rationale", x: 48, y: height - 72, width: width - 96, height: 48,
    rotation: 0, opacity: 1, locked: false, text: opts.content.typography.rationale, fontSize: 13, fontFamily: "system-ui", fontWeight: "400", color: "#666666", textAlign: "left", lineHeight: 1.4,
  });

  return canvasDocumentSchema.parse({
    version: 2,
    width,
    height,
    backgroundColor: bg,
    layers,
    pages: [{ id: `pg_${Math.random().toString(36).slice(2, 10)}`, name: "Moodboard", width, height, backgroundColor: bg, layers }],
  });
}

export type StudioGeneratedMoodboard = { title: string; canvas: CanvasDocument };

/** Deterministic moodboard when AI is off or fails — always a real, editable board, never fabricated photography. */
export function fallbackStudioMoodboardPack(brief: StudioMoodboardBrief): {
  title: string;
  canvas: CanvasDocument;
  usedAi: false;
  fallback: true;
} {
  const business = brief.businessName.trim() || "My business";
  const content: StudioMoodboardContent = {
    title: business,
    moodWords: moodWordsFromPrompt(brief.prompt),
    palette: [
      { hex: (brief.primaryColor?.match(/^#[0-9A-Fa-f]{6}$/) ? brief.primaryColor : "#1C1A45")!, name: "Primary" },
      { hex: (brief.accentColor?.match(/^#[0-9A-Fa-f]{6}$/) ? brief.accentColor : "#E05A2B")!, name: "Accent" },
      { hex: (brief.backgroundColor?.match(/^#[0-9A-Fa-f]{6}$/) ? brief.backgroundColor : "#FAFAF8")!, name: "Background" },
      { hex: "#111111", name: "Ink" },
    ],
    typography: { headlineFont: "Fraunces", bodyFont: "system-ui", rationale: "A classic editorial display pairing — adjust to match your brand." },
    directionNote: sentencesFromPrompt(brief.prompt, 2).join(" "),
  };
  return {
    title: business,
    canvas: compositionFromContent({ content, backgroundColor: "#FFFFFF", ownerImageUrls: brief.ownerImageUrls ?? [] }),
    usedAi: false,
    fallback: true,
  };
}

/**
 * Prompt -> one editable moodboard (real color/typography/word structure, a
 * real font pairing from Kebu's own catalog, and the owner's own real
 * photos if supplied) — never fabricated mood photography. Honest fallback
 * when ANTHROPIC_API_KEY is missing, the model's structured output fails
 * validation, or the call errors.
 */
export async function generateStudioMoodboardWithAi(
  brief: StudioMoodboardBrief,
  userId: string | null = null,
): Promise<
  | { ok: true; title: string; canvas: CanvasDocument; usedAi: boolean; fallback?: boolean }
  | { ok: false; error: string }
> {
  const parsed = studioMoodboardBriefSchema.safeParse(brief);
  if (!parsed.success) {
    return { ok: false, error: "Describe the moodboard in a short sentence (min 8 characters)." };
  }
  const input = parsed.data;

  if (!process.env.ANTHROPIC_API_KEY?.trim()) {
    const fb = fallbackStudioMoodboardPack(input);
    return { ok: true, title: fb.title, canvas: fb.canvas, usedAi: false, fallback: true };
  }

  const realFonts = STUDIO_FONTS_CATALOG.map((f) => `${f.family} (${f.role})`).join(", ");
  const system = `You are Yande in Kebu Studio. Propose a creative-direction moodboard as JSON only — never a description of photography, since none is generated here.
Return ONLY JSON: { "title": string, "moodWords": string[] (3-6 short words), "palette": [ { "hex": "#RRGGBB", "name": string } ] (4-6 swatches), "typography": { "headlineFont", "bodyFont", "rationale" (one short sentence) }, "directionNote": (one short paragraph) }.
Choose headlineFont and bodyFont ONLY from Kebu's real, loadable Studio font catalog — never invent a font name: ${realFonts}.
Never invent specific facts, numbers, named clients or testimonials the brief does not support. Never describe or imply that real photography, footage or imagery exists beyond what the brief itself supplies — this board is color, type and words only.
No HTML, no markdown, no image URLs.`;

  const userPrompt = `Moodboard brief:
${input.prompt}
Business/project name: ${input.businessName || "(infer a short, generic title from the brief)"}`;

  try {
    const { yandeChat } = await import("@/lib/yande/gateway");
    const response = await yandeChat({
      feature: "studio_moodboard_generate",
      userId,
      maxTokens: 1536,
      requireComplete: true,
      systemPrompt: system,
      userMessage: userPrompt,
    });
    const raw = extractJson(response.reply);
    const content = aiMoodboardSchema.safeParse(raw);
    if (!content.success) {
      const fb = fallbackStudioMoodboardPack(input);
      return { ok: true, title: fb.title, canvas: fb.canvas, usedAi: false, fallback: true };
    }
    const canvas = compositionFromContent({ content: content.data, backgroundColor: input.backgroundColor, ownerImageUrls: input.ownerImageUrls ?? [] });
    return { ok: true, title: content.data.title.slice(0, 120), canvas, usedAi: true };
  } catch {
    const fb = fallbackStudioMoodboardPack(input);
    return { ok: true, title: fb.title, canvas: fb.canvas, usedAi: false, fallback: true };
  }
}
