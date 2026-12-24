import { z } from "zod";
import {
  VIDEO_ASPECT_PRESETS,
  emptyStudioComposition,
  newCompositionId,
  studioCompositionSchema,
  type StudioComposition,
} from "@/lib/studio/composition";

/**
 * Studio — AI-generated editable video projects (H5).
 *
 * Kebu has no configured video/image-generation provider, so this does not
 * fabricate stock footage, AI-rendered clips or placeholder media URLs —
 * that would be exactly the "fake functionality" this project forbids. What
 * it honestly generates is a real, editable multi-track `storyboard`-mode
 * StudioComposition: a structured scene outline (titles/captions/timing)
 * compiled into real timeline clips using the existing `designLayer`
 * mechanism ("keeps imported layers editable instead of flattening to page
 * images") for a colored background per scene plus a real caption clip on
 * the dedicated caption track. It opens in the ordinary Studio video editor
 * exactly like a hand-built project — no new rendering/export/timeline code
 * — and the user drops their own real footage into each scene from there.
 */

export const studioVideoBriefSchema = z.object({
  prompt: z.string().trim().min(8).max(800),
  businessName: z.string().trim().max(120).optional().default(""),
  primaryColor: z.string().trim().max(40).optional(),
  accentColor: z.string().trim().max(40).optional(),
  backgroundColor: z.string().trim().max(40).optional(),
  // Mirrors app/api/studio/video/route.ts's own createSchema literal list —
  // matched here, not derived from VIDEO_ASPECT_PRESETS, to keep the
  // literal union zod needs for type inference.
  aspect: z.enum(["9:16", "1:1", "16:9", "4:5", "spotify_canvas"]).optional().default("9:16"),
  /** Requested scene count; the model/fallback may return fewer if the brief is thin. */
  sceneCount: z.number().int().min(3).max(10).optional().default(5),
});

export type StudioVideoBrief = z.infer<typeof studioVideoBriefSchema>;

const aiSceneSchema = z.object({
  name: z.string().trim().min(1).max(120),
  caption: z.string().trim().min(1).max(200),
  durationMs: z.number().int().min(1500).max(8000).optional().default(3000),
});

const aiVideoSchema = z.object({
  title: z.string().trim().min(1).max(120),
  scenes: z.array(aiSceneSchema).min(3).max(10),
});

export type StudioVideoScene = z.infer<typeof aiSceneSchema>;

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

function sceneColors(opts: { primaryColor?: string; accentColor?: string; backgroundColor?: string }, index: number): string {
  const palette = [
    opts.backgroundColor ?? "#0F0D33",
    opts.primaryColor ?? "#1C1A45",
    opts.accentColor ?? "#E05A2B",
  ];
  return palette[index % palette.length]!;
}

/** Compiles a title + scene outline into a real, editable storyboard composition — no fabricated media. */
function compositionFromScenes(opts: {
  title: string;
  scenes: StudioVideoScene[];
  businessName: string;
  primaryColor?: string;
  accentColor?: string;
  backgroundColor?: string;
  aspect: (typeof VIDEO_ASPECT_PRESETS)[number]["id"];
}): StudioComposition {
  const preset = VIDEO_ASPECT_PRESETS.find((p) => p.id === opts.aspect) ?? VIDEO_ASPECT_PRESETS[0]!;
  let composition = emptyStudioComposition({ width: preset.width, height: preset.height, editMode: "storyboard" });
  const videoTrack = composition.tracks.find((t) => t.kind === "video")!;
  const captionTrack = composition.tracks.find((t) => t.kind === "caption")!;

  let cursorMs = 0;
  const clips: StudioComposition["clips"] = [];
  const storyboard: StudioComposition["storyboard"] = [];

  opts.scenes.forEach((scene, index) => {
    const sceneId = newCompositionId("sc");
    const durationMs = scene.durationMs;
    const fill = sceneColors(opts, index);

    storyboard.push({ id: sceneId, name: scene.name.slice(0, 120), intent: scene.caption.slice(0, 500), durationMs, order: index });

    clips.push({
      id: newCompositionId("cl"),
      trackId: videoTrack.id,
      name: scene.name.slice(0, 120),
      sourceUrl: "",
      startMs: cursorMs,
      durationMs,
      sourceInMs: 0,
      speed: 1,
      volume: 1,
      opacity: 1,
      fadeInMs: index === 0 ? 0 : 200,
      fadeOutMs: index === opts.scenes.length - 1 ? 0 : 200,
      x: 0,
      y: 0,
      scale: 1,
      rotation: 0,
      sceneId,
      chromaEnabled: false,
      chromaColor: "#00FF00",
      chromaSimilarity: 0.4,
      brightness: 0,
      contrast: 0,
      saturation: 0,
      designLayer: { type: "rect", fill },
    });

    clips.push({
      id: newCompositionId("cl"),
      trackId: captionTrack.id,
      name: "Caption",
      sourceUrl: "",
      startMs: cursorMs,
      durationMs,
      sourceInMs: 0,
      speed: 1,
      volume: 1,
      opacity: 1,
      fadeInMs: 0,
      fadeOutMs: 0,
      x: 0,
      y: 0,
      scale: 1,
      rotation: 0,
      sceneId,
      captionText: scene.caption.slice(0, 500),
      chromaEnabled: false,
      chromaColor: "#00FF00",
      chromaSimilarity: 0.4,
      brightness: 0,
      contrast: 0,
      saturation: 0,
      designLayer: { type: "text", text: scene.caption.slice(0, 500), fontSize: 36, fontWeight: "700", color: "#FFFFFF", textAlign: "center" },
    });

    cursorMs += durationMs;
  });

  composition = { ...composition, storyboard, clips };
  return studioCompositionSchema.parse(composition);
}

export type StudioGeneratedVideo = { title: string; composition: StudioComposition };

/** Deterministic multi-scene storyboard when AI is off or fails — always a real, editable project. */
export function fallbackStudioVideoPack(brief: StudioVideoBrief): {
  title: string;
  composition: StudioComposition;
  usedAi: false;
  fallback: true;
} {
  const business = brief.businessName.trim() || "My business";
  const ideaLines = sentencesFromPrompt(brief.prompt, 3);
  const scenes: StudioVideoScene[] = [
    { name: "Opening", caption: business, durationMs: 2500 },
    { name: "The idea", caption: ideaLines[0] ?? brief.prompt.slice(0, 160), durationMs: 3500 },
    { name: "Why it matters", caption: ideaLines[1] ?? "Edit this scene with your own footage and message.", durationMs: 3500 },
    { name: "Call to action", caption: "Get in touch — add your own details here.", durationMs: 2500 },
  ];
  return {
    title: business,
    composition: compositionFromScenes({
      title: business,
      scenes,
      businessName: business,
      primaryColor: brief.primaryColor,
      accentColor: brief.accentColor,
      backgroundColor: brief.backgroundColor,
      aspect: brief.aspect,
    }),
    usedAi: false,
    fallback: true,
  };
}

/**
 * Prompt -> one editable, multi-scene Studio video project (real storyboard
 * + timeline clips, not a generated video file). Honest fallback when
 * ANTHROPIC_API_KEY is missing, the model's structured output fails
 * validation, or the call errors.
 */
export async function generateStudioVideoWithAi(
  brief: StudioVideoBrief,
  userId: string | null = null,
): Promise<
  | { ok: true; title: string; composition: StudioComposition; usedAi: boolean; fallback?: boolean }
  | { ok: false; error: string }
> {
  const parsed = studioVideoBriefSchema.safeParse(brief);
  if (!parsed.success) {
    return { ok: false, error: "Describe the video in a short sentence (min 8 characters)." };
  }
  const input = parsed.data;

  if (!process.env.ANTHROPIC_API_KEY?.trim()) {
    const fb = fallbackStudioVideoPack(input);
    return { ok: true, title: fb.title, composition: fb.composition, usedAi: false, fallback: true };
  }

  const system = `You are Yande in Kebu Studio. Generate an editable video storyboard outline as JSON only.
Return ONLY JSON: { "title": string, "scenes": [ { "name", "caption" (one short on-screen caption line), "durationMs" (1500-8000) } ] }.
This plans scene structure and on-screen captions only — no real footage exists yet, so never invent that a shot, actor, product demo or location was filmed; write the caption as copy the owner will record or film to match.
Never invent specific facts, numbers, dates, named clients or testimonials the brief does not support — write generic, honest copy the owner can edit instead.
No HTML, no markdown. Keep captions short and readable on a phone screen.
Return ${input.sceneCount} scenes unless the brief is too thin to support that many — never pad with repeated or fabricated content.`;

  const userPrompt = `Video brief:
${input.prompt}
Business/project name: ${input.businessName || "(infer a short, generic title from the brief)"}
Requested scene count: ${input.sceneCount}`;

  try {
    const { yandeChat } = await import("@/lib/yande/gateway");
    const response = await yandeChat({
      feature: "studio_video_generate",
      userId,
      maxTokens: 2048,
      requireComplete: true,
      systemPrompt: system,
      userMessage: userPrompt,
    });
    const raw = extractJson(response.reply);
    const video = aiVideoSchema.safeParse(raw);
    if (!video.success) {
      const fb = fallbackStudioVideoPack(input);
      return { ok: true, title: fb.title, composition: fb.composition, usedAi: false, fallback: true };
    }
    const composition = compositionFromScenes({
      title: video.data.title,
      scenes: video.data.scenes,
      businessName: input.businessName || video.data.title,
      primaryColor: input.primaryColor,
      accentColor: input.accentColor,
      backgroundColor: input.backgroundColor,
      aspect: input.aspect,
    });
    return { ok: true, title: video.data.title.slice(0, 120), composition, usedAi: true };
  } catch {
    const fb = fallbackStudioVideoPack(input);
    return { ok: true, title: fb.title, composition: fb.composition, usedAi: false, fallback: true };
  }
}
