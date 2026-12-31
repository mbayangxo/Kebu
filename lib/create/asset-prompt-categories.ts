/**
 * Pure, client-safe constants for the asset-prompt-generation feature — deliberately split out
 * of lib/create/asset-prompt-gen.ts, which imports lib/yande/gateway.ts ("server-only", pulling
 * in lib/yande/providers/anthropic.ts and its own "server-only" Anthropic SDK dependency
 * transitively). A "use client" component may safely import from THIS file, but must never
 * import anything from asset-prompt-gen.ts directly, or the bundler drags the whole server-only
 * module graph into the client bundle (confirmed by hitting the real error this split fixes:
 * "Failed to resolve import \"server-only\"" from a client-rendered browser test).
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

export const ASSET_PROMPT_CATEGORY_LABEL: Record<AssetPromptCategory, string> = {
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
