/**
 * Builder font catalog (3C DESIGN FREEZE §13): pure data, no host/React/DOM dependency.
 * This is the canonical source — `lib/create/builder-fonts.ts` re-exports it for the
 * existing Builder UI call sites. Lives in creative-core (not lib/create) because the
 * native `text` primitive's `fontFamily`/`fontWeight` props (see primitives.ts) must stay
 * within the Creative Core's own module graph; Creative Core never imports lib/create.
 *
 * New font choices require a supplied web font or a system font. Previously saved
 * Satoshi values remain valid in theme/content schemas and retain CSS fallback.
 */
export const BUILDER_FONT_OPTIONS = [
  "Inter",
  "DM Sans",
  "Space Grotesk",
  "Manrope",
  "IBM Plex Sans",
  "Helvetica Neue",
  "Arial",
  "Georgia",
  "Playfair Display",
  "Cormorant Garamond",
  "Libre Baskerville",
  "Fraunces",
  "Oswald",
  "Bebas Neue",
  "Syne",
  "Abril Fatface",
  "Lobster",
  "Dancing Script",
  "Great Vibes",
  "Pacifico",
  "Steelfish",
] as const;

export type BuilderFontFamily = (typeof BUILDER_FONT_OPTIONS)[number];

export const BUILDER_FONT_WEIGHT_OPTIONS = [
  { value: 300, label: "Light" },
  { value: 400, label: "Regular" },
  { value: 500, label: "Medium" },
  { value: 600, label: "Semibold" },
  { value: 700, label: "Bold" },
  { value: 800, label: "Extra bold" },
  { value: 900, label: "Black" },
] as const;

export const BUILDER_FONT_GROUPS = [
  { label: "Clean", fonts: ["Inter","DM Sans","Space Grotesk","Manrope","IBM Plex Sans","Helvetica Neue","Arial"] },
  { label: "Editorial", fonts: ["Georgia","Playfair Display","Cormorant Garamond","Libre Baskerville","Fraunces"] },
  { label: "Display", fonts: ["Oswald","Bebas Neue","Syne","Abril Fatface","Steelfish"] },
  { label: "Script", fonts: ["Lobster","Dancing Script","Great Vibes","Pacifico"] },
] as const;
