import { z } from "zod";
import { yandeStructured, type YandeImage } from "@/lib/yande/gateway";

/**
 * Creative Asset Generation (owner directive, "Reference Recreation and Creative Asset
 * Generation") — the "Kebu must not depend entirely on customers supplying every required
 * photograph and decorative asset" half of that directive, for the case named explicitly in
 * the same message: "where live image-generation providers are unavailable, identify that
 * limitation honestly, support importing externally generated assets, and continue all
 * actionable work." Confirmed by direct repo-wide search before writing this file: there is no
 * image-generation provider anywhere in Kebu (no `generateImage`/DALL-E/Stable Diffusion/etc. —
 * unlike the text-generation path, nothing dormant exists here either). That call is genuinely
 * not available; this file does not attempt one.
 *
 * What IS real and available without any image-generation credential: writing a precise,
 * usable text prompt for an external image generator, which is itself a text-generation task —
 * the already-live, already-configured Anthropic-backed Yandé gateway handles it exactly like
 * any other structured-output feature (see lib/create/ai-generate.ts for the sibling pattern).
 * The resulting external image, once the customer brings it back in, already flows through
 * Kebu's real existing pipeline unmodified: lib/create/segment-upload.ts's `loadSegmentSource`
 * accepts either an already-uploaded Kebu storage object OR a local `data:image/png` the
 * customer opened directly in Cutout Studio — there is no gating by the photo's origin. An
 * externally-generated image is therefore already a first-class input to the real precision
 * segmentation (`/api/create/segment`), the hardened silhouette-outline filter
 * (`silhouette-outline.tsx`, D75), and the layering system, with zero new plumbing required.
 * That "import path" is real today; what's missing is a UI that tells the customer they can do
 * this at all, and a tool that writes the actual prompt — both addressed here.
 */

export const ASSET_PROMPT_CATEGORIES = [
  "editorial_photography",
  "fashion_photography",
  "architectural_photography",
  "individual_building",
  "transparent_cutout",
  "animal",
  "flower",
  "object",
  "decorative_element",
  "texture_background",
  "illustration",
] as const;
export type AssetPromptCategory = (typeof ASSET_PROMPT_CATEGORIES)[number];

const CATEGORY_LABEL: Record<AssetPromptCategory, string> = {
  editorial_photography: "photorealistic editorial photography",
  fashion_photography: "fashion photography (a posed subject, one specific outfit/look)",
  architectural_photography: "intact architectural or cityscape photography",
  individual_building: "a single isolated building or structure",
  transparent_cutout: "a transparent cutout subject (no background)",
  animal: "an animal",
  flower: "a flower or floral arrangement",
  object: "a decorative or prop object",
  decorative_element: "a decorative graphic element (icon-like, not a photograph)",
  texture_background: "a texture, paper, or background surface",
  illustration: "an illustration (not a photograph)",
};

export const assetPromptBriefSchema = z.object({
  category: z.enum(ASSET_PROMPT_CATEGORIES),
  /** What the asset should actually show — the customer's own words, kept as-is, never invented. */
  subject: z.string().trim().min(1).max(500),
  /** Lighting/color/perspective/treatment direction — optional, carried into every prompt in a collection verbatim. */
  styleDirection: z.string().trim().max(500).optional(),
  /** How many related prompts to generate as one coherent collection (same lighting/perspective/color language). */
  collectionSize: z.number().int().min(1).max(8).default(1),
  /** True when the asset is meant to depict the actual customer (or another real, identified person)
   * rather than a generic/stock subject — requires at least one reference photo, see below. */
  representsRealPerson: z.boolean().default(false),
});
export type AssetPromptBrief = z.infer<typeof assetPromptBriefSchema>;

export const generatedAssetPromptSchema = z.object({
  /** The shared lighting/perspective/color/treatment language every prompt below was built around —
   * shown to the customer so they understand why the set should look coherent, and reusable verbatim
   * if they ask for one more matching asset later. */
  sharedStyleNotes: z.string().min(1),
  prompts: z
    .array(
      z.object({
        label: z.string().min(1).max(120),
        /** The actual text to paste into an external image generator. */
        prompt: z.string().min(1).max(1200),
      }),
    )
    .min(1)
    .max(8),
});
export type GeneratedAssetPrompts = z.infer<typeof generatedAssetPromptSchema>;

const MAX_REFERENCE_IMAGES = 3;

export function buildAssetPromptSystemPrompt(brief: AssetPromptBrief): string {
  const categoryLabel = CATEGORY_LABEL[brief.category];
  const lines = [
    "You write precise, usable text prompts for an EXTERNAL image-generation tool the customer will paste them into themselves (Kebu does not generate the image itself).",
    `Asset category: ${categoryLabel}.`,
    `What it should show, in the customer's own words — follow this exactly, do not invent a different subject: "${brief.subject}"`,
  ];
  if (brief.styleDirection) {
    lines.push(`Style direction to carry through every prompt: "${brief.styleDirection}"`);
  }
  if (brief.collectionSize > 1) {
    lines.push(
      `Generate exactly ${brief.collectionSize} related prompts forming ONE coherent collection — every prompt must share the same lighting direction, camera perspective, color palette, and overall photographic/illustrative treatment, varying only the specific pose/angle/detail each one needs. State that shared language once in sharedStyleNotes, then write each prompt so it would visibly match the others if generated separately.`,
    );
  } else {
    lines.push("Generate exactly 1 prompt. Still fill in sharedStyleNotes with the style/lighting/color language the prompt itself uses, so the customer can reuse it for a matching asset later.");
  }
  if (brief.representsRealPerson) {
    lines.push(
      "This asset is meant to depict a REAL, SPECIFIC person — one or more reference photos of them are attached below. Write the prompt to require the external tool to preserve THIS person's actual facial features, skin tone, hair, and build, as shown in the attached reference. Never write a generic physical description of an unrelated person, and never invent identity details not visible in the reference.",
    );
  } else {
    lines.push("This asset does not depict any specific real person — do not reference an identity to preserve.");
  }
  if (brief.category === "transparent_cutout") {
    lines.push("Since this is a transparent-cutout asset, the prompt must explicitly ask for a plain, uncluttered, high-contrast background suitable for clean extraction (e.g. solid color or simple studio backdrop) — never a busy scene — so Kebu's own segmentation tool can cut it out precisely once the customer brings it back.");
  }
  lines.push(
    "Write real, specific, usable prompt text — camera/lens language, lighting description, composition, mood — not a vague one-line description. Return nothing except the structured result.",
  );
  return lines.join("\n");
}

export async function generateAssetPrompts(opts: {
  brief: AssetPromptBrief;
  userId: string | null;
  referenceImages?: YandeImage[];
}): Promise<{ ok: true; result: GeneratedAssetPrompts } | { ok: false; error: string }> {
  if (opts.brief.representsRealPerson && !(opts.referenceImages?.length)) {
    return { ok: false, error: "A reference photo of the real person is required when this asset should depict them." };
  }
  const images = opts.referenceImages?.slice(0, MAX_REFERENCE_IMAGES);
  try {
    const { output } = await yandeStructured({
      feature: "asset_prompt_generate",
      userId: opts.userId,
      systemPrompt: buildAssetPromptSystemPrompt(opts.brief),
      schema: generatedAssetPromptSchema,
      images,
      data: { category: opts.brief.category, subject: opts.brief.subject, collectionSize: opts.brief.collectionSize },
      maxTokens: 2000,
    });
    return { ok: true, result: output };
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : "Could not generate asset prompts." };
  }
}
