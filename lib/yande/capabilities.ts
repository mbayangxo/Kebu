/**
 * Yandé capability classes (queue item #13 — see
 * docs/KEBU_YANDE_PROVIDER_ARCHITECTURE_AND_LIVE_AI_ACCEPTANCE.md). A capability is the KIND
 * of work a caller needs done — reasoning, coding, understanding an image, generating one,
 * etc. — distinct from WHICH provider/model actually does it. lib/yande/router.ts picks the
 * provider for a declared capability; this file is the single source of truth for which
 * capabilities are real today versus missing, so that claim lives in one auditable place
 * instead of being repeated (and able to drift) across docs, code comments and reports.
 *
 * This status table is a real, direct-audit finding (confirmed by grep across lib/yande,
 * lib/studio, lib/create before writing it — zero matches for openai/OpenAI/ollama/fal.ai/
 * replicate/elevenlabs/stability, and zero frame-extraction/video-analysis code anywhere):
 * only reasoning, coding and visual_understanding are functional, and only through Anthropic.
 * Every other capability is missing entirely — no mocked/simulated version of them exists
 * either; "missing" here means no integration at all, not an untested one.
 */

export const YANDE_CAPABILITIES = [
  "reasoning",
  "coding",
  "visual_understanding",
  "video_analysis",
  "image_generation",
  "video_generation",
  "audio",
  "3d",
] as const;
export type YandeCapability = (typeof YANDE_CAPABILITIES)[number];

export type YandeCapabilityStatus = "functional" | "missing";

export type YandeCapabilityStatusEntry = {
  status: YandeCapabilityStatus;
  /** Provider ids (lib/yande/providers/*) that currently serve this capability — empty when missing. */
  providers: readonly string[];
  /** One honest, human-readable sentence: what's real, what isn't, and why. */
  note: string;
};

export const YANDE_CAPABILITY_STATUS: Record<YandeCapability, YandeCapabilityStatusEntry> = {
  reasoning: {
    status: "functional",
    providers: ["anthropic"],
    note: "Real text reasoning via yandeChat/yandeStructured, routed through the Anthropic provider.",
  },
  coding: {
    status: "functional",
    providers: ["anthropic"],
    note: "Same chat/structured path as reasoning — no coding-specific model routing exists yet, Anthropic serves it.",
  },
  visual_understanding: {
    status: "functional",
    providers: ["anthropic"],
    note: "Real static-image review via yandeChat's images param (Claude vision) — up to 3 images per call today.",
  },
  video_analysis: {
    status: "missing",
    providers: [],
    note: "No frame extraction or video-native model call exists anywhere in this codebase. Not simulated either.",
  },
  image_generation: {
    status: "missing",
    providers: [],
    note: "No diffusion/image-generation endpoint is integrated. Nothing in Studio or Builder generates a real raster image from a prompt today.",
  },
  video_generation: {
    status: "missing",
    providers: [],
    note: "No video-generation endpoint is integrated.",
  },
  audio: {
    status: "missing",
    providers: [],
    note: "No text-to-speech, speech-to-text, or audio-generation integration exists.",
  },
  "3d": {
    status: "missing",
    providers: [],
    note: "Studio's own 3D engine renders authored scenes; no AI model that generates 3D assets from a prompt is integrated.",
  },
};

export function isCapabilityFunctional(capability: YandeCapability): boolean {
  return YANDE_CAPABILITY_STATUS[capability].status === "functional";
}

export function providersForCapability(capability: YandeCapability): readonly string[] {
  return YANDE_CAPABILITY_STATUS[capability].providers;
}
