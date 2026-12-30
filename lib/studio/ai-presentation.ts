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
 * Studio — AI-generated editable presentations (decks).
 *
 * A deck is ONE Studio design (`design_type: "pitch_deck_slide"`) whose
 * `canvas.pages` holds one real Studio page per slide — the same multi-page
 * document model the editor already uses for motion/video sequencing. There
 * is no separate "presentation" document type and no flattening to images:
 * every slide opens in the ordinary Studio canvas editor, with the existing
 * page rail for add/duplicate/reorder/delete, exactly like any other
 * multi-page Studio project.
 */

export const studioPresentationBriefSchema = z.object({
  prompt: z.string().trim().min(8).max(800),
  businessName: z.string().trim().max(120).optional().default(""),
  primaryColor: z.string().trim().max(40).optional(),
  accentColor: z.string().trim().max(40).optional(),
  backgroundColor: z.string().trim().max(40).optional(),
  /** Requested slide count; the model/fallback may return fewer if the brief is thin. */
  slideCount: z.number().int().min(3).max(12).optional().default(6),
});

export type StudioPresentationBrief = z.infer<typeof studioPresentationBriefSchema>;

const aiSlideSchema = z.object({
  heading: z.string().trim().min(1).max(120),
  body: z.array(z.string().trim().min(1).max(200)).max(6).default([]),
  layout: z.enum(["title", "content", "closing"]).optional().default("content"),
});

const aiPresentationSchema = z.object({
  title: z.string().trim().min(1).max(120),
  slides: z.array(aiSlideSchema).min(3).max(12),
});

export type StudioPresentationSlide = z.infer<typeof aiSlideSchema>;

export type StudioGeneratedPresentation = {
  title: string;
  canvas: CanvasDocument;
};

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

/** Builds the layers for one slide; pure and deterministic given inputs. */
function slideLayers(opts: {
  width: number;
  height: number;
  accent: string;
  heading: string;
  body: string[];
  layout: "title" | "content" | "closing";
  slideIndex: number;
  slideTotal: number;
  businessName: string;
}): CanvasLayer[] {
  const { width, height } = opts;
  const layers: CanvasLayer[] = [];

  if (opts.layout === "title") {
    layers.push({
      id: newLayerId(),
      type: "text",
      name: "Deck title",
      x: width * 0.08,
      y: height * 0.36,
      width: width * 0.84,
      height: height * 0.22,
      rotation: 0,
      opacity: 1,
      locked: false,
      text: opts.heading.slice(0, 120),
      fontSize: 64,
      fontFamily: "Fraunces",
      fontWeight: "700",
      color: "#FFFFFF",
      textAlign: "left",
    });
    if (opts.body[0]) {
      layers.push({
        id: newLayerId(),
        type: "text",
        name: "Subtitle",
        x: width * 0.08,
        y: height * 0.6,
        width: width * 0.7,
        height: height * 0.14,
        rotation: 0,
        opacity: 1,
        locked: false,
        text: opts.body[0].slice(0, 200),
        fontSize: 24,
        fontFamily: "system-ui",
        fontWeight: "400",
        color: "#FFFFFFCC",
        textAlign: "left",
      });
    }
    const business = opts.businessName.trim();
    if (business) {
      layers.push({
        id: newLayerId(),
        type: "text",
        name: "Business",
        x: width * 0.08,
        y: height * 0.1,
        width: width * 0.6,
        height: 36,
        rotation: 0,
        opacity: 1,
        locked: false,
        text: business,
        fontSize: 18,
        fontFamily: "system-ui",
        fontWeight: "600",
        color: opts.accent,
        textAlign: "left",
      });
    }
  } else {
    layers.push({
      id: newLayerId(),
      type: "text",
      name: "Heading",
      x: width * 0.08,
      y: height * 0.12,
      width: width * 0.84,
      height: height * 0.16,
      rotation: 0,
      opacity: 1,
      locked: false,
      text: opts.heading.slice(0, 120),
      fontSize: opts.layout === "closing" ? 48 : 40,
      fontFamily: "Fraunces",
      fontWeight: "700",
      color: "#FFFFFF",
      textAlign: "left",
    });
    layers.push({
      id: newLayerId(),
      type: "rect",
      name: "Accent rule",
      x: width * 0.08,
      y: height * 0.3,
      width: width * 0.14,
      height: 6,
      rotation: 0,
      opacity: 1,
      locked: false,
      fill: opts.accent,
      cornerRadius: 3,
    });
    const bodyText = opts.body
      .slice(0, 6)
      .map((line) => `•  ${line.slice(0, 200)}`)
      .join("\n");
    if (bodyText) {
      layers.push({
        id: newLayerId(),
        type: "text",
        name: "Body",
        x: width * 0.08,
        y: height * 0.38,
        width: width * 0.8,
        height: height * 0.5,
        rotation: 0,
        opacity: 1,
        locked: false,
        text: bodyText.slice(0, 500),
        fontSize: 26,
        fontFamily: "system-ui",
        fontWeight: "400",
        lineHeight: 1.5,
        color: "#FFFFFFE0",
        textAlign: "left",
      });
    }
  }

  layers.push({
    id: newLayerId(),
    type: "text",
    name: "Slide number",
    x: width * 0.9,
    y: height * 0.94,
    width: width * 0.08,
    height: 24,
    rotation: 0,
    opacity: 1,
    locked: false,
    text: `${opts.slideIndex + 1} / ${opts.slideTotal}`,
    fontSize: 12,
    fontFamily: "system-ui",
    fontWeight: "600",
    color: "#FFFFFF66",
    textAlign: "right",
  });

  return layers;
}

function slidesToCanvas(opts: {
  title: string;
  slides: { heading: string; body: string[]; layout: "title" | "content" | "closing" }[];
  businessName: string;
  backgroundColor?: string;
  accentColor?: string;
}): CanvasDocument {
  const { width, height } = artboardSize("pitch_deck_slide");
  const bg = opts.backgroundColor ?? "#0F0D33";
  const accent = opts.accentColor ?? "#E05A2B";
  const total = opts.slides.length;

  const pages: CanvasPage[] = opts.slides.map((slide, i) => ({
    id: newPageId(),
    name: i === 0 ? "Title" : slide.layout === "closing" ? "Closing" : `Slide ${i + 1}`,
    width,
    height,
    backgroundColor: bg,
    layers: slideLayers({
      width,
      height,
      accent,
      heading: slide.heading,
      body: slide.body,
      layout: slide.layout,
      slideIndex: i,
      slideTotal: total,
      businessName: opts.businessName,
    }),
  }));

  return canvasDocumentSchema.parse({
    version: 2,
    width,
    height,
    backgroundColor: bg,
    layers: pages[0]!.layers,
    pages,
  });
}

/** Deterministic multi-slide deck when AI is off or fails — always a real, editable multi-page project. */
export function fallbackStudioPresentationPack(brief: StudioPresentationBrief): {
  title: string;
  canvas: CanvasDocument;
  usedAi: false;
  fallback: true;
} {
  const business = brief.businessName.trim() || "My business";
  const ideaLines = sentencesFromPrompt(brief.prompt, 3);
  const title = business;

  const slides: { heading: string; body: string[]; layout: "title" | "content" | "closing" }[] = [
    { heading: business, body: [ideaLines[0] ?? brief.prompt.slice(0, 160)], layout: "title" },
    { heading: "The idea", body: ideaLines, layout: "content" },
    {
      heading: "What's in this deck",
      body: [
        "Every slide here is a real, editable Studio page.",
        "Add, duplicate, reorder or delete slides from the page rail.",
        "Replace this placeholder copy with your own before sharing.",
      ],
      layout: "content",
    },
    { heading: "Thank you", body: ["Add your contact details here."], layout: "closing" },
  ];

  return {
    title,
    canvas: slidesToCanvas({
      title,
      slides,
      businessName: business,
      backgroundColor: brief.backgroundColor,
      accentColor: brief.accentColor,
    }),
    usedAi: false,
    fallback: true,
  };
}

/**
 * Prompt → one editable, multi-page Studio deck (structured JSON pages, not
 * flattened images). Honest fallback when ANTHROPIC_API_KEY is missing, the
 * model's structured output fails validation, or the call errors — never a
 * partially-built or fabricated deck.
 */
export async function generateStudioPresentationWithAi(
  brief: StudioPresentationBrief,
  userId: string | null = null,
): Promise<
  | { ok: true; title: string; canvas: CanvasDocument; usedAi: boolean; fallback?: boolean }
  | { ok: false; error: string }
> {
  const parsed = studioPresentationBriefSchema.safeParse(brief);
  if (!parsed.success) {
    return { ok: false, error: "Describe the presentation in a short sentence (min 8 characters)." };
  }
  const input = parsed.data;

  if (!process.env.ANTHROPIC_API_KEY?.trim()) {
    const fb = fallbackStudioPresentationPack(input);
    return { ok: true, title: fb.title, canvas: fb.canvas, usedAi: false, fallback: true };
  }

  const system = `You are Yande in Kebu Studio. Generate an editable presentation outline as JSON only.
Return ONLY JSON: { "title": string, "slides": [ { "heading", "body": string[] (up to 5 short bullets), "layout": "title"|"content"|"closing" } ] }.
The first slide must use layout "title" (heading = the deck/business title, body[0] optional one-line subtitle, no bullets).
The last slide should use layout "closing" (a short thank-you / next-steps / contact slide).
All other slides use layout "content" with a short heading and up to 5 short bullets.
Never invent specific facts, numbers, dates, named clients, testimonials or claims the brief does not support — write generic, honest copy the owner can edit instead.
No HTML, no markdown, no image URLs. Keep lines short for mobile Africa.
Return ${input.slideCount} slides unless the brief is too thin to support that many — never pad with repeated or fabricated content.`;

  const userPrompt = `Presentation brief:
${input.prompt}
Business/project name: ${input.businessName || "(infer a short, generic title from the brief)"}
Requested slide count: ${input.slideCount}`;

  try {
    const { yandeChat } = await import("@/lib/yande/gateway");
    const response = await yandeChat({
      feature: "studio_presentation_generate",
      userId,
      maxTokens: 2048,
      requireComplete: true,
      systemPrompt: system,
      userMessage: userPrompt,
    });
    const raw = extractJson(response.reply);
    const deck = aiPresentationSchema.safeParse(raw);
    if (!deck.success) {
      const fb = fallbackStudioPresentationPack(input);
      return { ok: true, title: fb.title, canvas: fb.canvas, usedAi: false, fallback: true };
    }
    const canvas = slidesToCanvas({
      title: deck.data.title,
      slides: deck.data.slides,
      businessName: input.businessName || deck.data.title,
      backgroundColor: input.backgroundColor,
      accentColor: input.accentColor,
    });
    return { ok: true, title: deck.data.title.slice(0, 120), canvas, usedAi: true };
  } catch {
    const fb = fallbackStudioPresentationPack(input);
    return { ok: true, title: fb.title, canvas: fb.canvas, usedAi: false, fallback: true };
  }
}
