/**
 * Advertising & Campaign Studio — ad format taxonomy, platform specs and safe zones.
 *
 * Roadmap: docs/product/KEBU-STUDIO-PROFESSIONAL-DEPARTMENTS-ROADMAP.md §4.
 * "Ad formats: static, carousel, video commercial, motion, interactive, 3D, UGC-style, print,
 * outdoor." This module names that exact taxonomy, maps each format to the real artboard sizes
 * and layout machinery that already exist (Studio's CanvasDocument for static/carousel/motion,
 * the shared studio_video_projects table for video, the KCD translator + native interaction
 * capability for interactive, the real immersive-space 3D engine for 3d) — no new rendering
 * engine, no parallel document model.
 *
 * Safe-zone insets below are documented, reasonable industry-standard approximations for where
 * a platform's own chrome (profile picture, caption bar, save/share icons) or a print/outdoor
 * medium's practical read margin typically sits — not pulled from a live platform API, and
 * never presented as pixel-exact for every account/app version. They exist so a generated ad's
 * real headline/CTA placement can be kept clear of that area by construction, not just flagged
 * after the fact.
 */
import {
  STUDIO_DESIGN_TYPES,
  artboardSize,
  type StudioDesignType,
} from "./canvas-document";

export const AD_FORMATS = [
  "static",
  "carousel",
  "video",
  "motion",
  "interactive",
  "3d",
  "ugc",
  "print",
  "outdoor",
] as const;
export type AdFormat = (typeof AD_FORMATS)[number];

export const AD_FORMAT_LABELS: Record<AdFormat, string> = {
  static: "Static",
  carousel: "Carousel",
  video: "Video commercial",
  motion: "Motion",
  interactive: "Interactive",
  "3d": "3D",
  ugc: "UGC-style",
  print: "Print",
  outdoor: "Outdoor",
};

export type SafeZone = { top: number; right: number; bottom: number; left: number };

export type AdPlatformSpec = {
  label: string;
  designType: StudioDesignType;
  /** Which ad formats this platform/placement genuinely supports. */
  formats: readonly AdFormat[];
  /** Fraction (0-1) of width/height to keep clear of chrome or practical read margin. */
  safeZone: SafeZone;
};

export const AD_PLATFORM_KEYS = [
  "instagram_feed",
  "instagram_story",
  "tiktok",
  "facebook_feed",
  "linkedin_feed",
  "pinterest_pin",
  "youtube_thumbnail",
  "print_flyer",
  "print_poster",
  "billboard",
] as const;
export type AdPlatformKey = (typeof AD_PLATFORM_KEYS)[number];

/** Widened to `Record<AdPlatformKey, AdPlatformSpec>` (not `as const`) so `.formats` reads as
 * plain `readonly AdFormat[]` everywhere it's accessed through a variable key — an `as const`
 * object here would narrow each entry's `formats` to its own fixed tuple, which breaks any
 * `.includes()` call made through a non-literal key. */
export const AD_PLATFORM_SPECS: Record<AdPlatformKey, AdPlatformSpec> = {
  instagram_feed: {
    label: "Instagram feed",
    designType: "instagram_post",
    formats: ["static", "carousel", "ugc", "motion", "interactive"],
    safeZone: { top: 0.04, right: 0.04, bottom: 0.04, left: 0.04 },
  },
  instagram_story: {
    label: "Instagram story/reel",
    designType: "instagram_story",
    // Profile/progress bar top, reply bar + icon strip bottom, share icons right.
    formats: ["static", "video", "motion", "ugc", "interactive"],
    safeZone: { top: 0.13, right: 0.13, bottom: 0.14, left: 0.04 },
  },
  tiktok: {
    label: "TikTok",
    designType: "tiktok_video_cover",
    formats: ["video", "motion", "ugc", "interactive"],
    safeZone: { top: 0.1, right: 0.16, bottom: 0.18, left: 0.04 },
  },
  facebook_feed: {
    label: "Facebook feed",
    designType: "facebook_post",
    formats: ["static", "carousel", "video", "motion", "interactive"],
    safeZone: { top: 0.04, right: 0.04, bottom: 0.04, left: 0.04 },
  },
  linkedin_feed: {
    label: "LinkedIn feed",
    designType: "linkedin_post",
    formats: ["static", "carousel", "video"],
    safeZone: { top: 0.04, right: 0.04, bottom: 0.04, left: 0.04 },
  },
  pinterest_pin: {
    label: "Pinterest pin",
    designType: "pinterest_pin",
    // Save button + account strip bottom-right.
    formats: ["static", "video"],
    safeZone: { top: 0.03, right: 0.03, bottom: 0.09, left: 0.03 },
  },
  youtube_thumbnail: {
    label: "YouTube thumbnail",
    designType: "youtube_thumbnail",
    // Duration pill bottom-right; keep clear so it never covers the CTA/headline.
    formats: ["static"],
    safeZone: { top: 0.03, right: 0.14, bottom: 0.12, left: 0.03 },
  },
  print_flyer: {
    label: "Print flyer (US Letter)",
    designType: "flyer",
    formats: ["print"],
    // Practical trim/bleed keep-out, not a literal press bleed spec.
    safeZone: { top: 0.03, right: 0.03, bottom: 0.03, left: 0.03 },
  },
  print_poster: {
    label: "Print poster",
    designType: "poster",
    formats: ["print"],
    safeZone: { top: 0.03, right: 0.03, bottom: 0.03, left: 0.03 },
  },
  billboard: {
    label: "Billboard / outdoor",
    designType: "billboard_landscape",
    // Read-at-distance margin, not a UI chrome.
    formats: ["outdoor"],
    safeZone: { top: 0.08, right: 0.08, bottom: 0.08, left: 0.08 },
  },
};

export function platformSpec(platform: AdPlatformKey): AdPlatformSpec {
  return AD_PLATFORM_SPECS[platform];
}

/** Platforms that genuinely support a given ad format, in a stable declared order. */
export function platformsForFormat(format: AdFormat): AdPlatformKey[] {
  return AD_PLATFORM_KEYS.filter((key) => AD_PLATFORM_SPECS[key].formats.includes(format));
}

export type SafeZoneRect = { x: number; y: number; width: number; height: number };

/** The real pixel rectangle a layout should keep its headline/CTA inside, for one platform's
 * own artboard size — computed from the platform's safe-zone fractions, not guessed per call. */
export function safeZoneRectFor(platform: AdPlatformKey): SafeZoneRect {
  const spec = platformSpec(platform);
  const { width, height } = artboardSize(spec.designType);
  const z = spec.safeZone;
  return {
    x: Math.round(width * z.left),
    y: Math.round(height * z.top),
    width: Math.round(width * (1 - z.left - z.right)),
    height: Math.round(height * (1 - z.top - z.bottom)),
  };
}

function assertKnownDesignType(t: StudioDesignType): void {
  if (!(STUDIO_DESIGN_TYPES as readonly string[]).includes(t)) {
    throw new Error(`Unknown Studio design type: ${t}`);
  }
}

for (const key of AD_PLATFORM_KEYS) assertKnownDesignType(AD_PLATFORM_SPECS[key].designType);
