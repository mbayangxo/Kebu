/**
 * Russian Legally Blonde / Elle assets — hosted on Kebu so the builder
 * does not depend on Tilda CDN (hotlink 403 → black empty layers).
 */
export const LEGALLY_BLONDE_ASSET_DIR = "/templates/legally-blonde";

export const LEGALLY_BLONDE_ASSETS = {
  backgroundLayer: `${LEGALLY_BLONDE_ASSET_DIR}/background.png`,
  titleLogo: `${LEGALLY_BLONDE_ASSET_DIR}/title-logo.svg`,
  cutoutLeft: `${LEGALLY_BLONDE_ASSET_DIR}/cutout-left.png`,
  cutoutRight: `${LEGALLY_BLONDE_ASSET_DIR}/cutout-right.png`,
  cutoutAccent: `${LEGALLY_BLONDE_ASSET_DIR}/cutout-accent.png`,
  cutoutSparkle: `${LEGALLY_BLONDE_ASSET_DIR}/cutout-sparkle.png`,
  macbook: `${LEGALLY_BLONDE_ASSET_DIR}/macbook.png`,
  sparkleGif: `${LEGALLY_BLONDE_ASSET_DIR}/cutout-sparkle.png`,
  heroPhoto: `${LEGALLY_BLONDE_ASSET_DIR}/hero-photo.png`,
} as const;

/**
 * Original Kebu art used by every default and seed from Dec 2026. The files above
 * were copied from the Behance reference (Tilda CDN). They stay only so existing
 * saved sites that still point at them keep rendering until owners replace them,
 * and new defaults never use them. See docs/REFERENCE-ART-REMOVAL.md.
 */
export const KEBU_ORIGINAL_COLLAGE_ASSETS = {
  backgroundLayer: "/templates/maylecor/pink-paper-original.webp",
} as const;

/** Map historic Tilda CDN URLs → local copies (existing sites keep working). */
export const LEGALLY_BLONDE_TILDA_TO_LOCAL: Record<string, string> = {
  "https://static.tildacdn.com/tild3639-6261-4261-b361-646339346430/_1.png":
    LEGALLY_BLONDE_ASSETS.backgroundLayer,
  "https://static.tildacdn.com/tild6237-6230-4862-b263-393533656538/Group_557.svg":
    LEGALLY_BLONDE_ASSETS.titleLogo,
  "https://static.tildacdn.com/tild6538-3665-4232-b661-376339363635/Group_556.png":
    LEGALLY_BLONDE_ASSETS.cutoutLeft,
  "https://static.tildacdn.com/tild3466-3462-4430-a336-313662643530/Group_555.png":
    LEGALLY_BLONDE_ASSETS.cutoutRight,
  "https://static.tildacdn.com/tild3333-3236-4631-a431-346338396264/Group_546_1.png":
    LEGALLY_BLONDE_ASSETS.cutoutAccent,
  "https://static.tildacdn.com/tild6339-6666-4433-b930-346262333339/Group_523_1.png":
    LEGALLY_BLONDE_ASSETS.cutoutSparkle,
  "https://static.tildacdn.com/tild3538-3362-4431-b431-373663306261/Group_569.png":
    LEGALLY_BLONDE_ASSETS.macbook,
  "https://static.tildacdn.com/tild3437-6635-4035-a165-323763313632/4.gif":
    LEGALLY_BLONDE_ASSETS.cutoutSparkle,
  "https://static.tildacdn.com/tild3063-6230-4137-a233-626364346663/photo.png":
    LEGALLY_BLONDE_ASSETS.heroPhoto,
};

export function localizeLegallyBlondeAssetUrl(url: string | null | undefined): string | null {
  if (url == null) return null;
  const trimmed = url.trim();
  if (!trimmed) return "";
  const localized = LEGALLY_BLONDE_TILDA_TO_LOCAL[trimmed] ?? trimmed;
  // Preserve saved layouts and historical snapshots while replacing the legacy texture.
  if (localized === LEGALLY_BLONDE_ASSETS.backgroundLayer || localized === "/templates/maylecor/paper-texture-bg.png") {
    return KEBU_ORIGINAL_COLLAGE_ASSETS.backgroundLayer;
  }
  return localized;
}

export function defaultLegallyBlondeHeroProps() {
  return {
    title: "Your Name Here",
    subtitle: "Your tagline — what you do and who you do it for",
    backgroundLayer: KEBU_ORIGINAL_COLLAGE_ASSETS.backgroundLayer,
    titleLogo: "",
    cutoutLeft: "",
    cutoutRight: "",
    cutoutAccent: "",
    cutoutSparkle: "",
    macbook: "",
    sparkleGif: "",
    heroPhoto: "",
    accentColor: "#e9006b",
    displayFont: "Steelfish",
    motionEnabled: true,
    showExtras: false,
    // No reference artwork: the title renders as text until the owner adds their own.
    titleAsText: true,
    appearance: "light" as const,
  };
}

/** Public starting point: reusable controls, no private artist or reference artwork. */
export function defaultCutoutCollageProps() {
  return {
    title: "Your name", subtitle: "", titleAsText: true,
    backgroundLayer: "", titleLogo: "", cutoutLeft: "", cutoutRight: "",
    cutoutAccent: "", cutoutSparkle: "", macbook: "", sparkleGif: "", heroPhoto: "",
    accentColor: "#e9006b", displayFont: "Steelfish", motionEnabled: true,
    scrollMode: "parallax" as const, showExtras: false, appearance: "light" as const,
    showChromeLogo: false, navLinks: [], socialLinks: [],
  };
}
