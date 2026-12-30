/**
 * Advertising & Campaign Studio — AI-assisted generation of genuinely distinct ad concepts.
 *
 * Split out from lib/studio/ad-concepts.ts (which stays client-safe: its pure archetype/canvas
 * builders are reused directly by a dev-only browser QA fixture) because this module reaches
 * the shared Yandé gateway (lib/yande/gateway.ts), which imports Next's "server-only" sentinel.
 * Next's bundler statically rejects ANY module that can even transitively reach "server-only"
 * from a Client Component's import graph — including behind a conditional dynamic import — so
 * this function must live in its own file that no client component ever imports, exactly the
 * existing convention lib/studio/ai-generate.ts's generateStudioCampaignWithAi() already
 * follows (it too is never imported from a .tsx client component).
 */
import { z } from "zod";
import {
  AD_ARCHETYPE_LABELS,
  archetypesForFormat,
  buildAdConceptCanvas,
  pickDistinctArchetypes,
  type AdArchetype,
  type AdConceptColors,
  type AdConceptSpec,
} from "@/lib/studio/ad-concepts";
import type { AdFormat, AdPlatformKey } from "@/lib/studio/ad-format";
import type { CanvasDocument } from "@/lib/studio/canvas-document";

const adConceptAngleSchema = z.object({
  headline: z.string().trim().min(1).max(120),
  subheadline: z.string().trim().max(200).optional(),
  cta: z.string().trim().max(40).optional(),
});
const adConceptsAiSchema = z.object({
  concepts: z.array(adConceptAngleSchema).min(1).max(6),
});

/** Archetype-specific creative-angle instructions, so the AI path's copy differs in *tone*
 * per concept too — distinctness isn't only layout, the roadmap's own complaint is about
 * concepts reading like near-duplicates of each other overall. */
const ARCHETYPE_ANGLE_HINT: Record<AdArchetype, string> = {
  full_bleed_hero: "a bold, benefit-led headline for a full-bleed hero photo moment",
  bold_split: "a confident, announcement-style headline (a launch or bold claim)",
  minimal_badge: "a short, premium, understated line — minimal, no exclamation points",
  quote_overlay: "a first-person, testimonial/social-proof style line, as if a real customer said it",
  grid_carousel_card: "a short, numbered/listicle-style line (step, reason, or feature)",
  ugc_caption_frame: "a casual, first-person caption the way a real customer would film it, not ad copy",
};

function fallbackAngleCopy(archetype: AdArchetype, prompt: string, business: string): z.infer<typeof adConceptAngleSchema> {
  const base = prompt.replace(/\s+/g, " ").trim();
  const short = base.length > 60 ? `${base.slice(0, 57).trim()}…` : base || `${business} is here`;
  switch (archetype) {
    case "minimal_badge":
      return { headline: short, cta: "Explore" };
    case "quote_overlay":
      return { headline: `"${short}"`, cta: "Discover" };
    case "grid_carousel_card":
      return { headline: short, subheadline: `Made for you by ${business}.`, cta: "Swipe to shop" };
    case "ugc_caption_frame":
      return { headline: `I tried ${business} and… ${short}`, cta: "Try it yourself" };
    case "bold_split":
      return { headline: short.toUpperCase(), cta: "Learn more" };
    case "full_bleed_hero":
    default:
      return { headline: short, subheadline: `Built for ${business}`, cta: "Shop now" };
  }
}

export type GeneratedAdConcept = {
  title: string;
  canvas: CanvasDocument;
  spec: AdConceptSpec;
};

export async function generateDistinctAdConcepts(opts: {
  prompt: string;
  businessName: string;
  format: AdFormat;
  platform: AdPlatformKey;
  colors: AdConceptColors;
  conceptCount?: number;
  seed?: string;
  productImageUrl?: string;
  userId?: string | null;
  useAi?: boolean;
}): Promise<{ concepts: GeneratedAdConcept[]; usedAi: boolean; fallback: boolean }> {
  const count = Math.max(1, Math.min(6, opts.conceptCount ?? 4));
  const seed = opts.seed ?? `${opts.businessName}:${opts.prompt}`;
  const archetypes = pickDistinctArchetypes(count, seed, archetypesForFormat(opts.format));

  let angles: z.infer<typeof adConceptAngleSchema>[] | null = null;
  let usedAi = false;
  // Check the env var directly before importing the gateway module at all (same discipline as
  // lib/studio/ai-generate.ts's generateStudioCampaignWithAi) — the gateway imports
  // "server-only", which must never load in a context without a configured key, including
  // tests that exercise the honest fallback path.
  if (opts.useAi && process.env.ANTHROPIC_API_KEY?.trim()) {
    try {
      const { yandeChat } = await import("@/lib/yande/gateway");
      const system = `You are Yandé in Kebu's Advertising & Campaign Studio. Generate ${archetypes.length} genuinely distinct ad concepts — one per listed creative angle, not variations of the same idea. Return ONLY JSON: { "concepts": [ { "headline", "subheadline", "cta" }, ... ] } in the exact same order as the angles given. Keep headlines under 12 words, mobile-first, for an African audience.`;
      const userMessage = `Business: ${opts.businessName}\nBrief: ${opts.prompt}\n\nCreative angles, one concept per angle, in order:\n${archetypes.map((a, i) => `${i + 1}. ${ARCHETYPE_ANGLE_HINT[a]}`).join("\n")}`;
      const response = await yandeChat({ feature: "studio_ad_concepts", userId: opts.userId ?? null, maxTokens: 1400, requireComplete: true, systemPrompt: system, userMessage });
      const cleaned = response.reply.replace(/```json\n?|\n?```/g, "").trim();
      const start = cleaned.indexOf("{");
      const end = cleaned.lastIndexOf("}");
      const raw = JSON.parse(start >= 0 && end > start ? cleaned.slice(start, end + 1) : cleaned);
      const parsed = adConceptsAiSchema.safeParse(raw);
      if (parsed.success && parsed.data.concepts.length >= archetypes.length) {
        angles = parsed.data.concepts.slice(0, archetypes.length);
        usedAi = true;
      }
    } catch {
      angles = null;
    }
  }
  if (!angles) {
    angles = archetypes.map((a) => fallbackAngleCopy(a, opts.prompt, opts.businessName));
  }

  // One shared conceptGroupId for the WHOLE batch (not one per concept) — these are genuinely
  // sibling variants of the same generate-ads call, and Advertising & Campaign Studio's A/B
  // variant comparison (lib/studio/ad-variant-metrics.ts) groups by this exact field. Derived
  // from the seed alone, deterministically, so the same seed still reproduces the same id.
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  const conceptGroupId = `cg_${hash.toString(36)}_${Date.now().toString(36)}`.slice(0, 40);

  const concepts: GeneratedAdConcept[] = archetypes.map((archetype, i) => {
    const angle = angles![i]!;
    const spec: AdConceptSpec = {
      archetype,
      copy: { business: opts.businessName, headline: angle.headline, subheadline: angle.subheadline, cta: angle.cta },
      colors: opts.colors,
      productImageUrl: opts.productImageUrl,
    };
    const canvas = buildAdConceptCanvas({ format: opts.format, platform: opts.platform, spec, conceptGroupId });
    return { title: `${opts.businessName} — ${AD_ARCHETYPE_LABELS[archetype]}`.slice(0, 120), canvas, spec };
  });

  return { concepts, usedAi, fallback: !usedAi };
}
