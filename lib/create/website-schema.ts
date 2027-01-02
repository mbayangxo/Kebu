import { cameraKeysSchema, hotspotsSchema } from "./model-camera";
import {tracksSchema} from "./scene-tracks";
import { z } from "zod";
import { collageVideosSchema } from "./collage-video";
import { collageTextFields } from "./collage-text";
import { outlineStyleSchema } from "./outline-style";
import { duotoneStyleSchema } from "./duotone-style";
import { creativeWorldSchema } from "./creative-world";
import { siteSeoSchema, containsUnsafeSiteContent } from "./site-seo";
import { navLinksArraySchema } from "./maylecor-nav";
import {
  pageDeviceLayoutsSchema,
  sectionMotionSchema,
  sectionA11ySchema,
  responsiveVisibilitySchema,
  dataBindingSchema,
  commerceBindingSchema,
  sectionInteractionSchema,
} from "./website-extensions";
import { HERO_HEIGHTS, normalizeLegacyHeroProps } from "./hero-section";
import { normalizeLegacyEditorialHeroProps } from "./editorial-hero-section";

export const SECTION_TYPES = [
  "navigation",
  "hero",
  "editorial-hero",
  "announcement-bar",
  "marquee",
  "split",
  "category-tiles",
  "text",
  "image",
  "gallery",
  "video",
  "audio",
  "map",
  "events",
  "features",
  "testimonials",
  "faq",
  "products",
  "quiz",
  "stats",
  "contact",
  "newsletter",
  "email-popup",
  "form",
  "blog-list",
  "community",
  "whatsapp",
  "joko",
  "countdown",
  "trust-badges",
  "social-proof",
  "floating-cta",
  "before-after",
  "hotspot-image",
  "reviews",
  "free-text",
  "footer",
  "maylecor-home",
  "maylecor-music",
  "legally-blonde-hero",
  "kdirection-home",
  "kdirection-page",
  "ouest-house",
  "editorial-cover",
  "crt-screen",
  "direction-grid",
  "scheduled-drops",
] as const;

export const sectionTypeSchema = z.enum(SECTION_TYPES);

export const themeSchema = z.object({
  experience:z.enum(["traditional","immersive","hybrid"]).optional(),
  entrance:z.enum(["none","iris","focus","curtain"]).optional(),
  entranceMs:z.number().int().min(250).max(1800).optional(),
  primary: z.string().trim().max(40).default("#0F0D33"),
  accent: z.string().trim().max(40).default("#00C851"),
  background: z.string().trim().max(40).default("#FAFAF8"),
  text: z.string().trim().max(40).default("#0F0D33"),
  /** Cards / panels surface. */
  surface: z.string().trim().max(40).optional(),
  /** Links and secondary accents. */
  link: z.string().trim().max(40).optional(),
  fontDisplay: z.string().trim().max(80).default("Fraunces"),
  fontBody: z.string().trim().max(80).default("system-ui"),
  spacing: z.enum(["compact", "comfortable", "airy"]).default("comfortable"),
  /** Max content column width for standard sections. */
  contentWidth: z.enum(["narrow", "default", "wide"]).optional(),
  /** Relative heading size — Shopify-style typography scale. */
  headingScale: z.enum(["sm", "md", "lg", "xl"]).optional(),
  /** Body text size. */
  bodySize: z.enum(["sm", "md", "lg"]).optional(),
  letterSpacing: z.enum(["tight", "normal", "wide"]).optional(),
  /** Desktop column count for the reusable site grid. Tablet/mobile derive from this. */
  gridColumns: z.union([z.literal(8), z.literal(12), z.literal(16)]).optional(),
  /** Gap between grid columns. Omitted values follow section spacing. */
  gridGutter: z.enum(["tight", "normal", "loose"]).optional(),
  /** Modular type-scale ratio used for caption → display roles. */
  typeRatio: z.enum(["compact", "balanced", "dramatic"]).optional(),
  /** Corner radius feel for cards and buttons. */
  radius: z.enum(["sharp", "soft", "round"]).optional(),
  /**
   * Opt-in richer motion (scroll-reveal, hero Ken Burns, product hover-zoom, animated quiz
   * transitions) for aesthetics that specifically call for it — defaults to no change in
   * behavior for every other template. "expressive" activates the effects; omitted/"none" keeps
   * the current static rendering.
   */
  motion: z.enum(["none", "expressive"]).optional(),
  /** Primary button look. */
  buttonStyle: z.enum(["solid", "outline", "soft"]).optional(),
  aestheticId: z.string().trim().max(40).optional(),
  /** Custom CSS injected at root of every page (max 10 KB). */
  customCss: z.string().trim().max(10000).optional(),
  /** ISO 4217 currency code (XOF, NGN, KES, GHS, ZAR, USD, EUR…). */
  currency: z.string().trim().max(8).optional(),
});

export const safeHref = z
  .string()
  .trim()
  .max(300)
  .refine(
    (v) =>
      v === "" ||
      v === "#" ||
      v.startsWith("#") ||
      v.startsWith("/") ||
      v.startsWith("https://") ||
      v.startsWith("http://") ||
      v.startsWith("mailto:") ||
      v.startsWith("tel:") ||
      /^[a-z0-9][a-z0-9-]*$/.test(v),
    { message: "Invalid URL" }
  );

export const imageUrl = z.union([
  z.literal(""),
  z.string().trim().url().max(2000),
  // Same-origin public assets (e.g. /templates/maylecor/portrait.jpg)
  z
    .string()
    .trim()
    .max(2000)
    .regex(/^\/[a-zA-Z0-9._\-/]+(\?[a-zA-Z0-9._\-=&%]+)?$/, "Invalid image path"),
]);

const socialLinksSchema = z
  .array(
    z.object({
      label: z.string().trim().max(40),
      iconUrl: z.preprocess((v) => v ?? "", imageUrl),
      href: safeHref,
    }),
  )
  .max(12)
  .default([]);

/** Side social rail placement — absolute inside the site, never viewport-fixed over the builder. */
const socialRailFields = {
  socialRailVisible: z.boolean().optional().default(true),
  socialRailBg: z.string().trim().max(80).optional().default("rgba(0,0,0,0.85)"),
  socialRailLeftPct: z.number().min(0).max(95).optional().default(0),
  socialRailTopPct: z.number().min(0).max(95).optional().default(12),
  socialRailIconSize: z.number().min(16).max(80).optional().default(40),
};

/** Per-device copy/layout overrides (W9) — tablet/mobile only; desktop uses base props. */
export const deviceOverridesSchema = z
  .object({
    tablet: z.record(z.string(), z.unknown()).optional(),
    mobile: z.record(z.string(), z.unknown()).optional(),
    /** Responsive state (lib/create/device-overrides.ts) — Customize / Needs review. */
    _state: z
      .object({
        mode: z.enum(["auto", "custom", "needs-review"]),
        baseHash: z.string().trim().max(32).optional(),
      })
      .optional(),
  })
  .optional();

/** Existing collage inspector fields, shared with responsive override validation. */
export const collageImagePresentationSchema = z.object({
  layerFrameAspectRatio: z.record(z.string().trim().min(1).max(40), z.number().finite().min(.02).max(50)).optional(),
  layerFrameFit: z.record(z.string().trim().min(1).max(40), z.enum(["cover", "contain", "fill"])).optional(),
  layerWidthScale: z.record(z.string().trim().min(1).max(40), z.number().finite().min(0.15).max(3)).optional(),
  layerHeightScale: z.record(z.string().trim().min(1).max(40), z.number().finite().min(0.15).max(3)).optional(),
  layerCrop: z.record(z.string().trim().min(1).max(40), z.number().finite().min(0).max(45)).optional(),
});

function validateCollagePresentationOverrides(props: { deviceOverrides?: z.infer<typeof deviceOverridesSchema> }, ctx: z.RefinementCtx) {
  for (const device of ["tablet", "mobile"] as const) {
    const bucket = props.deviceOverrides?.[device];
    if (!bucket) continue;
    const result = collageImagePresentationSchema.safeParse(bucket);
    if (!result.success) for (const issue of result.error.issues) ctx.addIssue({ code: "custom", path: ["deviceOverrides", device, ...issue.path], message: issue.message });
  }
}

/** Builder-owned presentation metadata shared by every section type. */
export const builderSectionMetaSchema = z.object({
  sectionPaddingY: z.enum(["tight", "normal", "spacious", "open"]).optional(),
  minHeightPx: z.number().int().min(0).max(4000).optional(),
  maxWidthPx: z.number().int().min(320).max(2400).optional(),
  marginTopPx: z.number().int().min(-400).max(800).optional(),
  marginBottomPx: z.number().int().min(-400).max(800).optional(),
  overflow: z.enum(["visible", "hidden", "clip"]).optional(),
  builderMotion: z.object({
    preset: z.enum(["none", "fade", "fade-up", "slide-left", "slide-right", "scale"]).default("none"),
    durationMs: z.number().int().min(100).max(3000).default(500),
    delayMs: z.number().int().min(0).max(3000).default(0),
    trigger: z.enum(["load", "scroll"]).default("scroll"),
  }).optional(),
}).partial();

export function parseSectionProps<T extends keyof typeof sectionPropsSchemas>(
  type: T,
  raw: Record<string, unknown>,
) {
  const content = sectionPropsSchemas[type].parse(raw);
  const meta = builderSectionMetaSchema.parse(raw);
  return { ...content, ...meta };
}

// Builder-owned presentation metadata (sectionPaddingY, minHeightPx, builderMotion, …) is merged
// onto every section's stored props by parseSectionProps/sectionPropsForSave (see that function and
// lib/create/section-props-boundary.ts) independently of this per-type content schema. These three
// content schemas use the same plain (non-strict) z.object as every other section type so that
// those shared, unrelated keys are stripped rather than rejected when present on the same props —
// a strict object here would make any save that also carries a generic presentation override fail
// with "Invalid props." even though the save boundary explicitly re-merges that metadata afterward.
const creativeHref = z.string().regex(/^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*)?$/).max(61);
const creativeLink = z.object({ label: z.string().trim().min(1).max(40), href: creativeHref });

export const sectionPropsSchemas = {
  "editorial-cover": z.object({
    hidden: z.boolean().optional(),
    sectionPaddingY: z.enum(["tight", "normal", "spacious", "open"]).optional(),
    title: z.string().trim().min(1).max(100),
    caption: z.string().trim().min(1).max(220),
    eyebrow: z.string().trim().max(60).optional(),
    imageUrl: imageUrl.optional(),
    imageAlt: z.string().trim().max(160).optional(),
    entryLabel: z.string().trim().min(1).max(40),
    entryHref: creativeHref,
  }),
  "crt-screen": z.object({
    hidden: z.boolean().optional(),
    sectionPaddingY: z.enum(["tight", "normal", "spacious", "open"]).optional(),
    title: z.string().trim().min(1).max(100),
    caption: z.string().trim().min(1).max(220),
    entryLabel: z.string().trim().min(1).max(40),
    entryHref: creativeHref,
  }),
  "direction-grid": z.object({
    hidden: z.boolean().optional(),
    sectionPaddingY: z.enum(["tight", "normal", "spacious", "open"]).optional(),
    title: z.string().trim().min(1).max(100),
    caption: z.string().trim().min(1).max(220),
    links: z.object({ up: creativeLink, right: creativeLink, down: creativeLink, left: creativeLink }),
  }),
  navigation: z.object({
    brand: z.string().trim().min(1).max(80),
    links: z
      .array(z.object({
        label: z.string().trim().max(40),
        href: safeHref,
        /** Regular dropdown children (standard nav) or mega-nav columns. */
        children: z.array(z.object({
          label: z.string().trim().max(40),
          href: safeHref,
          /** Mega-nav only: second-level items shown in a column under this child. */
          grandchildren: z.array(z.object({ label: z.string().trim().max(40), href: safeHref })).max(8).optional(),
        })).max(12).optional(),
        /** Mega-nav only: column label shown above the children group. */
        columnLabel: z.string().trim().max(60).optional(),
        /** Mega-nav only: optional featured image or banner in the dropdown panel. */
        featuredImage: imageUrl.optional(),
        featuredImageAlt: z.string().trim().max(120).optional(),
      }))
      .max(12)
      .default([]),
    /**
     * standard = regular nav with simple dropdown on hover.
     * mega = full-width dropdown panel with columns per top-level link — like Fashion Nova / Best Buy.
     */
    navStyle: z.enum(["standard", "mega"]).optional().default("standard"),
    /** compact → fullscreen width; combined with navScale. */
    navSize: z.enum(["compact", "comfortable", "large", "fullscreen"]).optional().default("comfortable"),
    navScale: z.number().min(0.7).max(2.2).optional().default(1),
    /** Top bar (regular) or left side rail. */
    navLayout: z.enum(["top", "side", "hamburger"]).optional().default("top"),
    /** Logo / brand alignment inside the nav bar. */
    logoAlign: z.enum(["left", "center", "right"]).optional().default("left"),
    /** Whether the nav bar sticks to the top on scroll. */
    navSticky: z.boolean().optional().default(true),
    /** Uploaded brand mark and site identity. */
    logoUrl: imageUrl.default(""),
    logoAlt: z.string().trim().max(120).optional().default(""),
    logoScale: z.number().min(0.5).max(4).optional().default(1),
    faviconUrl: imageUrl.default(""),
    /** Header typography can intentionally differ from the site body. */
    fontFamily: z.string().trim().max(120).optional(),
    fontWeight: z.number().int().min(100).max(900).optional(),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  /** Legacy template field names are normalized first (normalizeLegacyHeroProps). */
  hero: z.preprocess(normalizeLegacyHeroProps, z.object({
    heading: z.string().trim().min(1).max(160),
    subheading: z.string().trim().max(400).default(""),
    buttonLabel: z.string().trim().max(60).default("Get started"),
    buttonHref: safeHref.default("#"),
    /** Optional second call-to-action, shown beside the first; "" or absent = none. */
    secondaryButtonLabel: z.string().trim().max(60).optional(),
    secondaryButtonHref: safeHref.optional(),
    align: z.enum(["left", "center"]).default("center"),
    background: z.string().trim().max(40).optional(),
    /**
     * Height (lib/create/hero-height.ts): "auto" fits the content; absent = legacy 80vh.
     * Unsupported stored values are dropped rather than failing the save.
     */
    minHeight: z.enum(HERO_HEIGHTS).optional().catch(undefined),
    /** Background photo (Builder upload URL); "" = none. */
    image: imageUrl.optional().catch(undefined),
    /** Darkening over the background photo, 0–0.9 (Builder "Overlay" slider); unset = 0.42. */
    overlayOpacity: z.number().min(0).max(0.9).optional().catch(undefined),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  })),
  /** Full-bleed image/video hero with text overlay — editorial layouts and fashion templates. */
  /** Legacy template field names are normalized first (normalizeLegacyEditorialHeroProps). */
  "editorial-hero": z.preprocess(normalizeLegacyEditorialHeroProps, z.object({
    /** Short line above the headline; "" or absent = none. */
    eyebrow: z.string().trim().max(120).optional(),
    heading: z.string().trim().min(1).max(160),
    subheading: z.string().trim().max(400).default(""),
    buttonLabel: z.string().trim().max(60).default(""),
    buttonHref: safeHref.default("#"),
    /** Optional second call-to-action, shown beside the first; "" or absent = none. */
    secondaryButtonLabel: z.string().trim().max(60).optional(),
    secondaryButtonHref: safeHref.optional(),
    imageUrl: imageUrl.default(""),
    imageAlt: z.string().trim().max(160).default(""),
    /** 0–1 dark overlay opacity over the image. */
    overlayOpacity: z.number().min(0).max(1).default(0.5),
    align: z.enum(["left", "center", "right"]).default("left"),
    /** Height of the hero block as a viewport-height percentage. */
    heightVh: z.number().int().min(40).max(100).default(80),
    background: z.string().trim().max(40).optional(),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  })),
  /** Sticky top bar with a short promotional message — high contrast, attention-grabbing. */
  "announcement-bar": z.object({
    text: z.string().trim().min(1).max(200),
    /** Optional link destination when the bar is clicked. */
    href: safeHref.optional(),
    /** Background hex (e.g. "#B91C1C" for red — use a bold color per Boie pattern). */
    background: z.string().trim().max(40).optional(),
    /** Text/foreground color. */
    color: z.string().trim().max(40).optional(),
    /** Alias kept for backward-compat with templates that use textColor. */
    textColor: z.string().trim().max(40).optional(),
    /**
     * ISO datetime string — when set, the bar shows a live countdown timer.
     * E.g. "2025-12-31T23:59:59Z" → "VENTE — il reste 2h 14min 08s".
     * Great for flash sales and limited-time offers (LUXORA "SALE ENDS TODAY" pattern).
     */
    countdownTo: z.string().trim().max(30).optional(),
    countdownLabel: z.string().trim().max(80).optional(),
    /**
     * When set, the bar shows a free-shipping progress indicator.
     * E.g. freeShippingThreshold: 15000 → "Encore 8 500 FCFA pour la livraison gratuite".
     */
    freeShippingThreshold: z.number().int().min(0).optional(),
    freeShippingCurrency: z.string().trim().max(6).optional().default("FCFA"),
    freeShippingAchievedText: z.string().trim().max(120).optional(),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  /** Horizontally scrolling text ticker — brand names, product categories, mottos. */
  marquee: z.object({
    items: z.array(z.string().trim().min(1).max(80)).min(1).max(24).default(["Kebu"]),
    /** Scroll speed in pixels per second. */
    speed: z.number().int().min(5).max(200).default(40),
    background: z.string().trim().max(40).optional(),
    color: z.string().trim().max(40).optional(),
    separator: z.string().trim().max(10).optional().default("·"),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  /** Two-column image + text layout — brand story, about, product feature. */
  split: z.object({
    heading: z.string().trim().max(160).optional(),
    body: z.string().trim().max(1200).default(""),
    imageUrl: imageUrl.default(""),
    imageAlt: z.string().trim().max(160).default(""),
    imagePosition: z.enum(["left", "right"]).default("right"),
    buttonLabel: z.string().trim().max(60).optional(),
    buttonHref: safeHref.optional(),
    background: z.string().trim().max(40).optional(),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  /** Grid of category / collection tiles — each is a clickable image + label. */
  "category-tiles": z.object({
    heading: z.string().trim().max(160).optional(),
    columns: z.union([z.literal(2), z.literal(3), z.literal(4)]).optional().default(4),
    items: z.preprocess(
      (v) => (Array.isArray(v) ? v : []),
      z.array(z.object({
        label: z.string().trim().min(1).max(60),
        href: safeHref.default("#"),
        imageUrl: imageUrl.default(""),
        description: z.string().trim().max(120).optional(),
      }))
      .max(12)
      .default([]),
    ),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  text: z.object({
    heading: z.string().trim().max(160).optional(),
    body: z.string().trim().min(1).max(2000),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  image: z.object({
    src: imageUrl,
    alt: z.string().trim().max(160).default(""),
    caption: z.string().trim().max(200).optional(),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  gallery: z.object({
    heading: z.string().trim().max(160).optional(),
    items: z.preprocess(
      (v) => (Array.isArray(v) ? v : []),
      z
        .array(
          z.object({
            src: z.string().trim().max(500),
            alt: z.string().trim().max(160).default(""),
            tracks:tracksSchema.optional(),
            modelUrl:z.string().trim().max(500).refine(v=>!v||/^https:\/\/[^\s\\]+$/i.test(v)).optional(),
            hotspots:hotspotsSchema.optional(),
            cameraKeys:cameraKeysSchema.optional(),
            animationClip:z.number().int().min(0).max(255).optional(),
            camera:z.enum(["orbit","rise","push","sweep"]).optional(),
            objectMotion:z.enum(["still","turn","lift"]).optional(),
            clipIn:z.number().min(0).max(99).optional(),
            clipOut:z.number().min(1).max(100).optional(),
            light:z.number().min(0).max(100).optional(),
            pinX:z.number().min(20).max(80).optional(),
            pinY:z.number().min(15).max(60).optional(),
            action:z.string().max(32).optional(),
            foreground:z.string().trim().max(500).refine(v=>!v||/^(https:\/\/|\/(?!\/))[^\s\\]+$/i.test(v)).optional(),
            videoSrc: z.string().trim().max(500).refine(value => !value || /^(https:\/\/[^\s\\]+|\/(?![\/\\])[^\s\\]+)$/i.test(value), "Use an HTTPS or site-relative video URL.").optional(),
            group: z.string().trim().max(60).optional(),
            /** Visual chapters: which original illustration to show (picked from the words when omitted). */
            art: z.enum(["school", "meal", "clinic", "groceries", "home", "jobs", "art", "mission", "stories"]).optional(),
            copy: z.string().trim().max(480).optional(),
            href: safeHref.optional().default(""),
          }),
        )
        .max(96)
        .default([]),
    ),
    /**
     * grid = thumbnails · single = one full-width photo · featured = first large + rest grid ·
     * carousel = horizontal scroll strip (LUXORA "Most-Loved Shades" pattern) ·
     * masonry = Pinterest-style unequal columns
     */
    layout: z.preprocess(v => v === "boarding" ? "reveal" : v, z.enum(["grid", "single", "featured", "carousel", "masonry", "reveal", "television", "cinema", "campaign-wall", "scroll-story", "directional-world", "immersive", "space", "television-3d", "board", "chapters"]).optional().default("grid")),
    /** layout "space": an editable 3D space (lib/create/immersive-space.ts). Validated where it is rendered and edited, so a bad value never blocks the whole site from loading. */
    space: z.unknown().optional(),
    /** Build It For Me may name a preset instead of writing a whole space. */
    spacePreset: z.enum(["aircraft", "restaurant", "screening", "gallery"]).optional(),
    /** sceneMode "lineup": a horizontal product carousel (scene-studio.tsx's own lineup mode), not a 3D space preset. */
    sceneMode: z.enum(["direct","orbit","lineup","timeline"]).optional(),
    tempo: z.number().min(150).max(2400).optional(),
    depth: z.number().min(0).max(100).optional(),
    creativeWorld: creativeWorldSchema.optional(),
    columns: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional().default(3),
    /**
     * Instagram handle (without @) — renders a "On the Gram" CTA card inside the grid
     * (Layers Beauty / Inspired theme pattern). Offline-first: photos are your own uploaded images.
     */
    instagramHandle: z.string().trim().max(60).optional(),
    followLabel: z.string().trim().max(60).optional().default("Suivez-nous"),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  video: z.object({
    heading: z.string().trim().max(160).optional(),
    /** Legacy single video — still works; prefer `items` for multi-video pages. */
    src: z.string().trim().max(500).optional().default(""),
    title: z.string().trim().max(120).optional(),
    caption: z.string().trim().max(200).optional(),
    /** Custom poster image (uploaded) for the legacy single video. */
    thumbnail: imageUrl.optional().default(""),
    items: z.preprocess(
      (v) => (Array.isArray(v) ? v : []),
      z
        .array(
          z.object({
            src: z.string().trim().max(500).default(""),
            title: z.string().trim().max(120).optional().default(""),
            caption: z.string().trim().max(200).optional().default(""),
            thumbnail: imageUrl.optional().default(""),
          }),
        )
        .max(24)
        .default([]),
    ),
    /** grid = thumbnail cards · single = one player · featured = first large + rest as thumbs */
    layout: z.enum(["grid", "single", "featured"]).optional().default("grid"),
    columns: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional().default(2),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  audio: z.object({
    heading: z.string().trim().max(160).optional(),
    /** Uploaded file URL, direct .mp3, or embed URL */
    src: z.string().trim().max(500).default(""),
    title: z.string().trim().max(120).optional(),
    artist: z.string().trim().max(80).optional(),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  map: z.object({
    heading: z.string().trim().max(160).default("Find us"),
    address: z.string().trim().max(240).optional(),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    zoom: z.number().int().min(1).max(18).default(14),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  events: z.object({
    heading: z.string().trim().max(160).default("Events"),
    items: z.preprocess(
      (v) => (Array.isArray(v) ? v : []),
      z
        .array(
          z.object({
            title: z.string().trim().min(1).max(120),
            date: z.string().trim().max(40),
            location: z.string().trim().max(120).optional(),
            description: z.string().trim().max(500).optional(),
            ticketUrl: safeHref.optional(),
          }),
        )
        .max(24)
        .default([]),
    ),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  features: z.object({
    heading: z.string().trim().max(160).default("Features"),
    subheading: z.string().trim().max(240).optional(),
    /** grid = cards · moodboard = animated mosaic tiles (May's World / artist hubs) */
    layout: z.enum(["grid", "moodboard"]).optional().default("grid"),
    /** Optional full-bleed background image behind the entire features section (image 1 pattern). */
    backgroundImageUrl: imageUrl.optional().default(""),
    background: z.string().trim().max(40).optional(),
    items: z.preprocess(
      (v) => (Array.isArray(v) ? v : []),
      z
        .array(
          z.object({
            title: z.string().trim().max(80),
            body: z.string().trim().max(240),
            href: z.string().trim().max(500).optional(),
            image: imageUrl.optional().default(""),
            /** Per-item illustration / photo (agency case study pattern — "VELVET THEORY"). */
            imageUrl: imageUrl.optional().default(""),
            /** Icon emoji or short label displayed above the title (e.g. "⚡", "🌿", "shield"). */
            icon: z.string().trim().max(80).optional(),
          }),
        )
        .max(12)
        .default([]),
    ),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  testimonials: z.object({
    heading: z.string().trim().max(160).default("What customers say"),
    /** Filter pill tags grouping review topics — e.g. "Hydration", "Texture & Feel". */
    topics: z.array(z.string().trim().max(60)).max(12).optional().default([]),
    items: z.preprocess(
      (v) => (Array.isArray(v) ? v : []),
      z.array(z.object({
        quote: z.string().trim().max(400),
        name: z.string().trim().max(80),
        role: z.string().trim().max(120).optional(),
        skinType: z.string().trim().max(60).optional(),
        skinConcern: z.string().trim().max(80).optional(),
        reviewTopics: z.array(z.string().trim().max(60)).max(6).optional().default([]),
        verified: z.boolean().optional(),
        rating: z.number().int().min(1).max(5).optional(),
        imageUrl: imageUrl.optional().default(""),
      }))
      .max(24)
      .default([]),
    ),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  faq: z.object({
    heading: z.string().trim().max(160).default("FAQ"),
    items: z.preprocess(
      (v) => (Array.isArray(v) ? v : []),
      z.array(z.object({ question: z.string().trim().max(200), answer: z.string().trim().max(800) }))
        .max(12)
        .default([]),
    ),
    /**
     * Optional "Still need help?" side panel shown next to the FAQ accordion
     * (Layers Beauty / split-FAQ pattern). Rendered as a right-hand panel with background image.
     */
    contactPanel: z.object({
      heading: z.string().trim().max(120).default("Encore des questions ?"),
      body: z.string().trim().max(300).default(""),
      buttonLabel: z.string().trim().max(60).default("Nous contacter"),
      buttonHref: safeHref.default("/contact"),
      background: z.string().trim().max(40).optional(),
      imageUrl: imageUrl.optional().default(""),
    }).optional(),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  products: z.object({
    heading: z.string().trim().max(160).default("Products"),
    /** How products appear on the shop page. */
    layout: z.enum(["grid", "grid-dense", "list", "featured", "carousel"]).optional().default("grid"),
    /** Columns for grid layouts (ignored for list). */
    columns: z.union([z.literal(2), z.literal(3), z.literal(4)]).optional().default(3),
    /**
     * How Place order opens — each aesthetic can pick a different checkout chrome.
     * inline = expand under product; sheet = bottom sheet; card = bordered panel; minimal = compact fields.
     */
    orderStyle: z.enum(["inline", "sheet", "card", "minimal"]).optional().default("inline"),
    orderCtaLabel: z.string().trim().max(40).optional().default("Place order"),
    items: z.preprocess(
      (v) => (Array.isArray(v) ? v : []),
      z
      .array(
        z.object({
          name: z.string().trim().min(1).max(120),
          description: z.string().trim().max(500).default(""),
          priceLabel: z.string().trim().max(60).default(""),
          imageUrl: imageUrl.default(""),
          whatsappMessage: z.string().trim().max(300).optional(),
          productId: z.string().uuid().optional(),
          /** Existing product cross-sell links must survive the section save boundary. */
          relatedProductIds: z.array(z.string().uuid()).max(24).optional(),
          isSubscription: z.boolean().optional(),
          subscriptionInterval: z
            .enum(["weekly", "monthly", "quarterly", "yearly"])
            .optional(),
          hasVariants: z.boolean().optional(),
          variants: z
            .array(
              z.object({
                id: z.string().uuid(),
                name: z.string().trim().max(120),
                option1: z.string().trim().max(60).default(""),
                option2: z.string().trim().max(60).default(""),
                option3: z.string().trim().max(60).default(""),
                priceLabel: z.string().trim().max(60).default(""),
                imageUrl: imageUrl.default(""),
              }),
            )
            .max(48)
            .optional(),
          /** ISO date string YYYY-MM-DD — displayed as freshness indicator on food/pharma product cards. */
          expiryDate: z.string().trim().max(10).optional(),
          /** Internal batch/lot reference for traceability. */
          batchCode: z.string().trim().max(40).optional(),
          /** Positive use cases — shown as ✓ checklist on product detail. E.g. "peaux grasses", "KP". */
          goodFor: z.array(z.string().trim().max(80)).max(8).optional().default([]),
          /** Contraindications — shown as ✗ list on product detail. */
          notGoodFor: z.array(z.string().trim().max(80)).max(6).optional().default([]),
          /** Icon+label attribute badges shown under the product (e.g. "🌿 Sans conservateurs"). */
          attributes: z.array(z.object({ icon: z.string().trim().max(4).optional(), label: z.string().trim().max(60) })).max(8).optional().default([]),
          /** Discount % shown when subscription is chosen. E.g. 10 → "Abonnement — économisez 10%". */
          subscriptionDiscount: z.number().int().min(1).max(50).optional(),
          /** "You might also like" — product names to surface as cross-sells (display only). */
          crossSells: z.array(z.string().trim().max(120)).max(4).optional().default([]),
          /** Short badge shown on the product card corner. E.g. "NOUVEAU", "PROMO", "EXCLUSIF EN LIGNE". */
          badge: z.string().trim().max(40).optional(),
          /** Comparison/original price shown struck-through beside current price. E.g. "24 000 FCFA". */
          valuePriceLabel: z.string().trim().max(60).optional(),
          /** Category tags used by client-side filter chips. E.g. ["visage", "hydratation"]. */
          filterTags: z.array(z.string().trim().max(40)).max(6).optional().default([]),
        }),
      )
      .max(24)
      .default([]),
    ),
    /** Label above the filter chip bar. E.g. "Filtrer par gamme". Shown only when items have filterTags. */
    filterLabel: z.string().trim().max(80).optional(),
    /**
     * Optional promotional banner card inserted into the product grid.
     * E.g. "Commandez 3 produits → livraison gratuite" — high contrast, like Sephora's bonus-points card.
     */
    promoBanner: z
      .object({
        text: z.string().trim().min(1).max(200),
        subtext: z.string().trim().max(120).optional(),
        background: z.string().trim().max(40).optional(),
        color: z.string().trim().max(40).optional(),
        /** Which grid position to insert it (0-indexed). Default: after 2nd product. */
        insertAfterIndex: z.number().int().min(0).max(23).optional().default(2),
      })
      .optional(),
    /**
     * Phase 3 — Commerce bindings: reference live Kebu Commerce products.
     * When set, the renderer fetches live product data; static items remain as fallback.
     */
    commerceBinding: commerceBindingSchema,
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  /**
   * Interactive product-finder / consultation quiz.
   * Each step asks one question; the final step fires a pre-filled WhatsApp message
   * containing all answers so the merchant can recommend products personally.
   */
  quiz: z.object({
    heading: z.string().trim().max(160).default("Trouvez votre routine"),
    subheading: z.string().trim().max(240).default(""),
    /** Label on the final WhatsApp send button. */
    ctaLabel: z.string().trim().max(60).default("Voir ma recommandation sur WhatsApp"),
    /** Merchant WhatsApp number (E.164, digits only). */
    whatsappPhone: z.string().trim().max(20).default(""),
    /** Prefix prepended to the WhatsApp message before answers. */
    whatsappIntro: z.string().trim().max(200).default("Bonjour, voici mes réponses au quiz :"),
    /**
     * "discount-gate" = single-question quiz that unlocks a promo code on completion
     * (Blume "Mystery Discount" pattern — great for capturing engagement before first order).
     * "recommender" = multi-step quiz showing an inline product recommendation on the page
     * (Blume "What are you looking for?" pattern).
     * "whatsapp" = default — all answers go into a pre-filled WhatsApp message.
     */
    mode: z.enum(["whatsapp", "recommender", "discount-gate"]).optional().default("whatsapp"),
    /** discount-gate only: the promo code to reveal after answering (sent via WhatsApp). */
    discountCode: z.string().trim().max(40).optional(),
    /** discount-gate only: teaser text before the code is revealed. */
    discountTeaser: z.string().trim().max(160).optional().default("Répondez pour débloquer votre code promo"),
    steps: z
      .array(
        z.object({
          id: z.string().trim().min(1).max(40),
          question: z.string().trim().min(1).max(200),
          /** Single-choice option list. */
          options: z.array(z.string().trim().min(1).max(80)).min(2).max(8),
          /** Emoji or short icon shown next to this step in the progress rail. */
          icon: z.string().trim().max(4).optional(),
          /**
           * recommender mode only: maps each option (by index) to a product name to recommend.
           * E.g. { "0": "Sérum Éclat", "1": "Crème Hydratante Légère" }
           */
          recommendations: z.record(z.string(), z.string().trim().max(120)).optional(),
        }),
      )
      .min(1)
      .max(6)
      .default([
        { id: "skin_type", question: "Quel est votre type de peau ?", options: ["Normale", "Mixte", "Grasse", "Sèche", "Sensible"], icon: "🌿" },
        { id: "concern", question: "Votre priorité principale ?", options: ["Éclat & teint unifié", "Hydratation profonde", "Anti-taches", "Anti-âge", "Pores & points noirs"], icon: "✨" },
        { id: "routine", question: "Votre routine actuelle ?", options: ["Je débute", "Routine simple (2–3 soins)", "Routine complète", "Soins naturels uniquement"], icon: "🕐" },
      ]),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  /**
   * Numbers/achievements strip — social proof for agencies, freelancers, coaches.
   * PORTUM portfolio pattern: "3,460+ Clients · 1,452+ Projects · 15+ Years of Experience".
   */
  stats: z.object({
    heading: z.string().trim().max(160).optional(),
    subheading: z.string().trim().max(240).optional(),
    layout: z.enum(["row", "grid"]).optional().default("row"),
    items: z
      .array(z.object({
        value: z.string().trim().min(1).max(40),
        label: z.string().trim().min(1).max(80),
        /** Optional suffix appended to value: "+" → "1 452+". */
        suffix: z.string().trim().max(10).optional(),
        /** Optional prefix: ">" or "+". */
        prefix: z.string().trim().max(10).optional(),
      }))
      .min(1)
      .max(8)
      .default([]),
    /**
     * Optional certification/accreditation badge floating beside the stats.
     * E.g. "Certified UX Professional", "ISO 9001", "Google Partner".
     */
    badge: z.object({
      label: z.string().trim().min(1).max(80),
      background: z.string().trim().max(40).optional(),
      color: z.string().trim().max(40).optional(),
    }).optional(),
    background: z.string().trim().max(40).optional(),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  contact: z.object({
    heading: z.string().trim().max(160).default("Contact"),
    email: z.union([z.literal(""), z.string().trim().email().max(254)]).optional(),
    phone: z.string().trim().max(40).optional(),
    address: z.string().trim().max(240).optional(),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  newsletter: z.object({
    heading: z.string().trim().max(160).default("Stay in the loop"),
    subheading: z.string().trim().max(240).default("Get updates, offers, and news by email."),
    buttonLabel: z.string().trim().max(40).default("Subscribe"),
    successMessage: z.string().trim().max(160).default("Thanks — you're on the list."),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  form: z.object({
    heading: z.string().trim().max(160).default("Contact us"),
    subheading: z
      .string()
      .trim()
      .max(240)
      .default("Send a message — we reply on WhatsApp or email."),
    buttonLabel: z.string().trim().max(40).default("Send"),
    successMessage: z.string().trim().max(160).default("Thanks — we received your message."),
    notifyEmail: z.union([z.literal(""), z.string().trim().email().max(254)]).optional(),
    /**
     * Visual style for the form container.
     * standard = clean flat fields (default);
     * card = bordered card with shadow;
     * dark = dark background, white fields;
     * split = accent panel left + white form right;
     * booking = appointment-booking feel with section labels.
     */
    formStyle: z.enum(["standard", "card", "dark", "split", "booking"]).optional().default("standard"),
    fields: z
      .array(
        z.object({
          id: z.string().trim().min(1).max(40),
          label: z.string().trim().min(1).max(80),
          type: z.enum(["text", "email", "phone", "textarea", "select"]).default("text"),
          required: z.boolean().default(false),
          placeholder: z.string().trim().max(120).default(""),
          options: z.array(z.string().trim().max(60)).max(12).default([]),
        }),
      )
      .min(1)
      .max(12)
      .default([
        { id: "name", label: "Your name", type: "text", required: true, placeholder: "", options: [] },
        { id: "email", label: "Email", type: "email", required: false, placeholder: "", options: [] },
        { id: "message", label: "Message", type: "textarea", required: true, placeholder: "", options: [] },
      ]),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  "blog-list": z.object({
    heading: z.string().trim().max(160).default("Blog"),
    subheading: z.string().trim().max(240).default("News and updates from our team."),
    postsPerPage: z.number().int().min(1).max(12).default(6),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  /** Fan/member community board: creator posts, signed-in members post + reply. Any site can enable this. */
  "community": z.object({
    heading: z.string().trim().max(160).default("Community"),
    subheading: z
      .string()
      .trim()
      .max(240)
      .default("Sign in to post and chat with other members."),
    signInPrompt: z.string().trim().max(240).default("Sign in or create a free Kebu account to join."),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  /** Overlay: cookie/privacy consent and/or email capture (persists via localStorage + DB list). */
  "email-popup": z.object({
    enabled: z.boolean().optional().default(true),
    mode: z.enum(["email", "consent", "both"]).default("both"),
    heading: z.string().trim().max(160).default("Stay in the loop"),
    body: z
      .string()
      .trim()
      .max(400)
      .default("Get offers by email. We respect your inbox — unsubscribe anytime."),
    buttonLabel: z.string().trim().max(40).default("Subscribe"),
    dismissLabel: z.string().trim().max(40).default("No thanks"),
    consentLabel: z
      .string()
      .trim()
      .max(200)
      .default("I agree to cookies needed for this site to work."),
    acceptConsentLabel: z.string().trim().max(40).default("Accept"),
    successMessage: z.string().trim().max(160).default("You're on the list."),
    delaySeconds: z.number().int().min(0).max(60).default(4),
    /** Days before showing again after dismiss (0 = every visit until accept). */
    remindAfterDays: z.number().int().min(0).max(365).default(14),
    /** If true, never show again after the first dismiss — ignores remindAfterDays. */
    showOnFirstVisitOnly: z.boolean().optional().default(false),
    /** Logo or card image shown above the heading. */
    imageUrl: imageUrl.optional(),
    /** Discount code revealed to the subscriber after signup. */
    discountCode: z.string().trim().max(80).optional(),
    /** Teaser shown instead of plain heading — e.g. "Get 15% off your first order". */
    discountTeaser: z.string().trim().max(200).optional(),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  whatsapp: z.object({
    label: z.string().trim().max(60).default("Chat on WhatsApp"),
    phone: z.string().trim().min(5).max(40),
    message: z.string().trim().max(200).optional(),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  joko: z.object({
    label: z.string().trim().max(60).default("Payer via Joko"),
    /** Joko merchant phone or identifier (E.164 digits only). */
    phone: z.string().trim().max(40).default(""),
    /** Optional direct Joko pay link (overrides phone-based link). */
    jokoPayLink: z.string().trim().max(500).optional(),
    message: z.string().trim().max(200).optional(),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  /**
   * Hero-sized countdown timer — great for drops, launches, flash sales, events.
   * Shows DD · HH · MM · SS with live JS countdown.
   */
  /**
   * Universal recurring-launch / content-drop section (ledger D29 — K-Direction's "recurring
   * artist launches" generalized: a product restock, a new episode, a seasonal menu, a monthly
   * drop — any customer's own concept, not hardcoded to any one business). Status (upcoming /
   * live / past) and recurrence rollover are pure date math computed at render time; see
   * lib/create/scheduled-drops.ts.
   */
  "scheduled-drops": z.object({
    heading: z.string().trim().max(160).optional().default("Launches"),
    subheading: z.string().trim().max(240).optional(),
    items: z.preprocess(
      (v) => (Array.isArray(v) ? v : []),
      z
        .array(
          z.object({
            id: z.string().trim().max(60).optional(),
            title: z.string().trim().min(1).max(120),
            description: z.string().trim().max(500).optional(),
            image: imageUrl.optional().default(""),
            /** ISO 8601 datetime of the first (or only) occurrence. */
            revealAt: z.string().trim().max(40),
            recurrence: z.enum(["none", "weekly", "monthly", "yearly"]).optional().default("none"),
            link: safeHref.optional(),
          }),
        )
        .max(24)
        .default([]),
    ),
    upcomingLabel: z.string().trim().max(40).optional().default("Coming"),
    liveLabel: z.string().trim().max(40).optional().default("Out now"),
    background: z.string().trim().max(40).optional(),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  countdown: z.object({
    heading: z.string().trim().max(160).optional(),
    subheading: z.string().trim().max(240).optional(),
    /** ISO 8601 datetime string — e.g. "2026-01-01T00:00:00Z". */
    target: z.string().trim().max(40).default(""),
    expiredMessage: z.string().trim().max(160).optional().default("L'événement a commencé !"),
    /** Optional redirect when countdown hits zero. */
    expiredHref: safeHref.optional(),
    background: z.string().trim().max(40).optional(),
    color: z.string().trim().max(40).optional(),
    /** Accent color for the digit numbers. Defaults to site accent. */
    accentColor: z.string().trim().max(40).optional(),
    /** hero = full-width section · strip = compact bar (like announcement-bar) · card = centered floating card */
    layout: z.enum(["hero", "strip", "card"]).optional().default("hero"),
    showDays: z.boolean().optional().default(true),
    labelDays: z.string().trim().max(20).optional().default("Jours"),
    labelHours: z.string().trim().max(20).optional().default("Heures"),
    labelMinutes: z.string().trim().max(20).optional().default("Minutes"),
    labelSeconds: z.string().trim().max(20).optional().default("Secondes"),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  /**
   * Trust / reassurance badge strip — conversion booster under hero or cart.
   * Secure payment · Fast shipping · Returns · WhatsApp support.
   */
  "trust-badges": z.object({
    items: z
      .array(z.object({
        icon: z.string().trim().max(8).optional(),
        label: z.string().trim().min(1).max(80),
        description: z.string().trim().max(120).optional(),
      }))
      .min(1)
      .max(8)
      .default([
        { icon: "🔒", label: "Paiement sécurisé", description: "Wave · Orange Money · Carte" },
        { icon: "🚚", label: "Livraison rapide", description: "Dakar · Abidjan · Accra" },
        { icon: "⭐", label: "Satisfait ou remboursé", description: "Échanges sans frais" },
        { icon: "💬", label: "Support WhatsApp", description: "Réponse en moins d'1h" },
      ]),
    background: z.string().trim().max(40).optional(),
    color: z.string().trim().max(40).optional(),
    /** strip = icon + label row · grid = 2×2 with descriptions */
    layout: z.enum(["strip", "grid"]).optional().default("strip"),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  /**
   * Social proof notification popup — cycling corner toasts showing recent orders.
   * "Fatou de Dakar vient de commander Kit Rituel · il y a 3 min"
   */
  "social-proof": z.object({
    items: z
      .array(z.object({
        name: z.string().trim().min(1).max(60),
        location: z.string().trim().max(80).optional(),
        product: z.string().trim().max(80).optional(),
        minutesAgo: z.number().int().min(1).max(120).optional().default(5),
      }))
      .min(1)
      .max(12)
      .default([
        { name: "Fatou", location: "Dakar", product: "Sérum Éclat", minutesAgo: 3 },
        { name: "Aminata", location: "Abidjan", product: "Kit Rituel", minutesAgo: 7 },
        { name: "Rokhaya", location: "Thiès", product: "Crème Nuit", minutesAgo: 12 },
      ]),
    /** Seconds between each notification. */
    interval: z.number().int().min(3).max(30).optional().default(8),
    position: z.enum(["bottom-left", "bottom-right"]).optional().default("bottom-left"),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  /**
   * Floating sticky CTA — WhatsApp / call button always visible at viewport corner.
   * Renders as position:fixed in live mode; inline preview in builder.
   */
  "floating-cta": z.object({
    type: z.enum(["whatsapp", "call", "link"]).optional().default("whatsapp"),
    phone: z.string().trim().max(40).default(""),
    message: z.string().trim().max(200).optional(),
    label: z.string().trim().max(60).optional().default("Commander sur WhatsApp"),
    /** Custom link (used when type = "link"). */
    href: safeHref.optional(),
    color: z.string().trim().max(40).optional(),
    position: z.enum(["bottom-right", "bottom-left"]).optional().default("bottom-right"),
    /** Show pulsing ring animation. */
    pulse: z.boolean().optional().default(true),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  /**
   * Side-by-side drag slider revealing a before/after photo pair.
   * Great for hair salons, skincare brands, makeup artists, construction before/after.
   */
  "before-after": z.object({
    heading: z.string().trim().max(160).optional(),
    subheading: z.string().trim().max(240).optional(),
    beforeImageUrl: imageUrl.default(""),
    afterImageUrl: imageUrl.default(""),
    beforeLabel: z.string().trim().max(40).optional().default("Before"),
    afterLabel: z.string().trim().max(40).optional().default("After"),
    /** 0–100 — where the divider starts (50 = middle). */
    initialPosition: z.number().min(0).max(100).optional().default(50),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  /**
   * Image with floating clickable pin circles — product tags, info tooltips.
   * Great for fashion lookbooks (tag the outfit), room design, equipment guides.
   */
  "hotspot-image": z.object({
    imageUrl: imageUrl.default(""),
    imageAlt: z.string().trim().max(160).default(""),
    heading: z.string().trim().max(160).optional(),
    pins: z.preprocess(
      (v) => (Array.isArray(v) ? v : []),
      z.array(z.object({
        id: z.string().trim().min(1).max(40),
        xPct: z.number().min(0).max(100),
        yPct: z.number().min(0).max(100),
        label: z.string().trim().max(80),
        description: z.string().trim().max(300).optional(),
        href: safeHref.optional(),
        priceLabel: z.string().trim().max(60).optional(),
      }))
      .max(12)
      .default([]),
    ),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  /** Customer product reviews widget — Yotpo-style star ratings, submit form, breakdown. */
  reviews: z.object({
    heading: z.string().trim().max(160).optional().default("Avis clients"),
    /** UUID of the product to show reviews for. If blank, shows a placeholder. */
    productId: z.string().uuid().optional(),
    /** Show the review submit form. Default true. */
    showForm: z.boolean().optional().default(true),
    /** How many reviews to show before "load more". */
    maxVisible: z.number().int().min(1).max(50).optional().default(6),
    layout: z.enum(["list", "grid"]).optional().default("list"),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  "free-text": z.object({
    heading: z.string().trim().max(160).optional(),
    minHeight: z.number().int().min(120).max(2400).default(420),
    backgroundImage: imageUrl.optional().default(""),
    blocks: z.preprocess(
      (v) => (Array.isArray(v) ? v : []),
      z
        .array(
          z.object({
            id: z.string().trim().min(1).max(80),
            text: z.string().trim().max(2000).default(""),
            x: z.number().min(0).max(100).default(8),
            y: z.number().min(0).max(100).default(8),
            width: z.number().min(15).max(100).default(84),
            fontSize: z.enum(["sm", "md", "lg", "xl", "hero"]).default("md"),
            /** Exact editor size in px. Preserves old semantic sizes when omitted. */
            fontSizePx: z.number().min(6).max(240).optional(),
            align: z.enum(["left", "center", "right"]).default("left"),
            color: z.string().trim().max(40).optional().default(""),
            fontFamily: z.string().trim().max(80).optional().default(""),
          }),
        )
        .max(24)
        .default([]),
    ),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  footer: z.object({
    text: z.string().trim().max(240).default(""),
    links: z
      .array(z.object({ label: z.string().trim().max(40), href: safeHref }))
      .max(6)
      .default([]),
    bgColor: z.string().trim().max(32).optional(),
    textColor: z.string().trim().max(32).optional(),
    fontFamily: z.string().trim().max(120).optional(),
    legalName: z.string().trim().max(120).optional(),
    copyrightYear: z.number().int().min(1900).max(2200).optional(),
    hidden: z.boolean().optional(),
    paddingTop: z.number().int().min(8).max(200).default(32),
    paddingBottom: z.number().int().min(8).max(200).default(32),
    deviceOverrides: deviceOverridesSchema,
  }),
  "maylecor-home": z.object({
    artistName: z.string().trim().min(1).max(80),
    backgroundImage: z.preprocess((v) => v ?? "", imageUrl),
    portraitMain: z.preprocess((v) => v ?? "", imageUrl),
    collageTop: z.preprocess((v) => v ?? "", imageUrl),
    collageMiddle: z.preprocess((v) => v ?? "", imageUrl),
    logoBanner: z.preprocess((v) => v ?? "", imageUrl),
    bottomLeft: z.preprocess((v) => v ?? "", imageUrl),
    bottomRight: z.preprocess((v) => v ?? "", imageUrl),
    logoSmall: z.preprocess((v) => v ?? "", imageUrl),
    ctaLabel: z.string().trim().min(1).max(120),
    musicPageSlug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(40).default("music"),
    homeLogoHref: safeHref.default("#top"),
    socialLinks: socialLinksSchema,
    ...socialRailFields,
    motionEnabled: z.boolean().optional().default(true),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  "maylecor-music": z.object({
    artistName: z.string().trim().min(1).max(80),
    albumArt: z.preprocess((v) => v ?? "", imageUrl),
    homePageSlug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(40).default("home"),
    tracks: z.preprocess(
      (v) => (Array.isArray(v) ? v : []),
      z
        .array(
          z.object({
            id: z.string().trim().min(1).max(40),
            title: z.string().trim().min(1).max(120),
            coverUrl: imageUrl.optional().default(""),
            audioUrl: z.string().trim().max(1024).refine(v=>!v||/^https:\/\//i.test(v)).optional(),
            links: z.preprocess(
              (v) => (Array.isArray(v) ? v : []),
              z
                .array(
                  z.object({
                    platform: z.enum(["spotify", "apple", "youtube", "soundcloud", "other"]),
                    href: safeHref.optional().default(""),
                  }),
                )
                .max(8)
                .default([]),
            ),
          }),
        )
        .max(24)
        .default([]),
    ),
    socialLinks: socialLinksSchema,
    ...socialRailFields,
    motionEnabled: z.boolean().optional().default(true),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  "legally-blonde-hero": z.object({
    title: z.string().trim().min(1).max(120),
    subtitle: z.string().trim().max(500),
    brandLabel: z.string().trim().max(80).optional(),
    backgroundLayer: z.preprocess((v) => v ?? "", imageUrl),
    titleLogo: z.preprocess((v) => v ?? "", imageUrl),
    cutoutLeft: z.preprocess((v) => v ?? "", imageUrl),
    cutoutRight: z.preprocess((v) => v ?? "", imageUrl),
    cutoutAccent: z.preprocess((v) => v ?? "", imageUrl),
    cutoutSparkle: z.preprocess((v) => v ?? "", imageUrl),
    macbook: z.preprocess((v) => v ?? "", imageUrl),
    sparkleGif: z.preprocess((v) => v ?? "", imageUrl),
    heroPhoto: z.preprocess((v) => v ?? "", imageUrl),
    accentColor: z.string().trim().max(40).default("#e9006b"),
    /** Steelfish = Russian original; swap to Oswald/Bebas/etc in editor. */
    displayFont: z.string().trim().max(80).optional().default("Steelfish"),
    motionEnabled: z.boolean().optional().default(true),
    navLinks: navLinksArraySchema.optional().default([]),
    /** Top nav size: compact / comfortable / large / fullscreen (edge-to-edge). */
    navSize: z.enum(["compact", "comfortable", "large", "fullscreen"]).optional().default("comfortable"),
    /** Extra scale on nav type & padding (0.7–2.2). */
    navScale: z.number().min(0.7).max(2.2).optional().default(1),
    /** Top bar (regular) or left side rail. */
    navLayout: z.enum(["top", "side"]).optional().default("top"),
    /**
     * How top nav labels render: words · built-in icons · custom photos/icons per link.
     * Per-link iconUrl always wins when set.
     */
    navDisplay: z.enum(["text", "icons", "photos"]).optional().default("text"),
    /** Small May logo in the upper chrome (click → home). Empty + showChromeLogo false = hidden. */
    chromeLogo: imageUrl.optional().default(""),
    showChromeLogo: z.boolean().optional().default(true),
    socialLinks: socialLinksSchema.optional().default([]),
    ...socialRailFields,
    /** Pixel nudges for Tilda layers while editing (keyed by layer id). */
    layerMoves: z
      .record(z.string(), z.object({ dx: z.number().min(-2000).max(2000), dy: z.number().min(-2000).max(2000) }))
      .optional()
      .default({}),
    showNavigation: z.boolean().optional().default(true),
    sceneVideos: collageVideosSchema.optional(),
    layerScroll: z.record(z.string(), z.object({ x: z.number().min(-600).max(600), y: z.number().min(-600).max(600) })).optional(),
    /** Absolute % positions for builder canvas layers (preferred over layerMoves for edit canvas). */
    layerPositions: z
      .record(
        z.string(),
        z.object({
          leftPct: z.number().min(-20).max(110),
          topPct: z.number().min(-20).max(110),
        }),
      )
      .optional()
      .default({}),
    /** Scale multipliers for layers / cutouts (1 = default). Mouse-resize writes here. */
    layerScales: z
      .record(z.string(), z.number().min(0.15).max(3))
      .optional()
      .default({}),
    /** No defaults: historical published payloads remain byte-stable. */
    ...collageImagePresentationSchema.shape,
    /** Per-device layer positions — tablet/mobile override the desktop layerPositions per layer id. */
    layerPositionsTablet: z
      .record(z.string(), z.object({ leftPct: z.number().min(-20).max(110), topPct: z.number().min(-20).max(110) }))
      .optional()
      .default({}),
    layerPositionsMobile: z
      .record(z.string(), z.object({ leftPct: z.number().min(-20).max(110), topPct: z.number().min(-20).max(110) }))
      .optional()
      .default({}),
    /** Per-device layer scales — tablet/mobile override the desktop layerScales per layer id. */
    layerScalesTablet: z.record(z.string(), z.number().min(0.15).max(3)).optional().default({}),
    layerScalesMobile: z.record(z.string(), z.number().min(0.15).max(3)).optional().default({}),
    /** Per-layer motion. Kept in sync by hand with `LAYER_MOTION_OPTIONS`
     * (app/components/create/circular-brand-ring.tsx — a client component this server-safe
     * schema file cannot import). Found and fixed this round: this enum previously only allowed
     * `spin`/`float`/`bob`/`none`, four of the eleven presets the real inspector dropdown and
     * `layerMotionClass` have supported for several rounds (fade/rise/slide-left/slide-right/pop/
     * blur-in/pulse were all already reachable in the UI but would have failed this schema on
     * save) — now widened to match reality, plus the new "lift" preset. */
    layerMotions: z
      .record(z.string(), z.enum(["none", "fade", "rise", "slide-left", "slide-right", "pop", "blur-in", "float", "bob", "pulse", "spin", "lift"]))
      .optional()
      .default({}),
    /** Real scroll-triggered entrance, additive and independent of the ambient `layerMotions`
     * above — a cutout can drift/spin ambiently (layerMotions) AND fly in once the first time
     * it scrolls into view (layerEntrance), since these render as two separately-gated wrapper
     * layers. Entrance-only presets (no ambient loops here — use layerMotions for those). */
    layerEntrance: z
      .record(z.string(), z.enum(["none", "fade", "rise", "slide-left", "slide-right", "pop", "blur-in"]))
      .optional()
      .default({}),
    /** Click-through links for built-in cutout slots (keyed by prop name, e.g. cutoutLeft). */
    layerLinks: z
      .record(z.string().trim().min(1).max(40), safeHref)
      .optional()
      .default({}),
    /** Paint order for built-in cutout slots + extras (1 = back, 80 = front). */
    layerZIndex: z
      .record(z.string().trim().min(1).max(40), z.number().int().min(1).max(80))
      .optional()
      .default({}),
    /** Per-layer opacity (0 = invisible, 1 = fully visible). */
    layerOpacity: z
      .record(z.string().trim().min(1).max(40), z.number().min(0).max(1))
      .optional()
      .default({}),
    /** Per-layer rotation override in degrees. */
    layerRotation: z
      .record(z.string().trim().min(1).max(40), z.number().min(-180).max(180))
      .optional()
      .default({}),
    /** Real silhouette-following outline/shadow for BUILT-IN cutout slots (cutoutLeft,
     * cutoutAccent, titleLogo, etc. — the actual hero photo, not just `extraCutouts`). Found this
     * round: `extraCutouts` already carried their own embedded `outline`/`duotone`/`frameShape`
     * fields, but the built-in named slots (referenced only by a string key, with no object to
     * embed a field on) had no equivalent — a real, previously-undiscovered gap, now closed the
     * same way every other per-slot override already works (layerZIndex/layerOpacity/... above). */
    layerOutline: z
      .record(z.string().trim().min(1).max(40), outlineStyleSchema)
      .optional()
      .default({}),
    /** Real duotone photo grading for built-in cutout slots — same gap/fix as `layerOutline`. */
    layerDuotone: z
      .record(z.string().trim().min(1).max(40), duotoneStyleSchema)
      .optional()
      .default({}),
    /** Real non-rectangular artistic frame shape for built-in cutout slots — same gap/fix. */
    layerFrameShape: z
      .record(z.string().trim().min(1).max(40), z.enum(["rect", "torn", "scallop", "blob"]))
      .optional()
      .default({}),
    /** Layers that remain visible but cannot be moved/resized until unlocked. */
    lockedLayers: z.preprocess(
      (v) => (Array.isArray(v) ? v : []),
      z.array(z.string().trim().min(1).max(40)).max(32).default([]),
    ),
    /** Built-in cutout keys the founder removed (do not fall back to Russian assets). */
    hiddenLayers: z.preprocess((v) => (Array.isArray(v) ? v : []), z.array(z.string().trim().min(1).max(40)).max(20).default([])),
    /** Solid accent color only — no photo background. */
    backgroundHidden: z.boolean().optional().default(false),
    /** Extra user cutouts on the hero artboard (drag / upload / delete). */
    extraCutouts: z.preprocess(
      (v) => (Array.isArray(v) ? v : []),
      z
        .array(
          z.object({
            id: z.string().trim().min(1).max(40),
            src: imageUrl,
            alt: z.string().trim().max(120).optional().default(""),
            href: safeHref.optional().default(""),
            topPct: z.number().min(-20).max(110).default(30),
            leftPct: z.number().min(-20).max(110).default(40),
            widthPct: z.number().min(4).max(80).default(14),
            rotate: z.number().min(-45).max(45).optional().default(0),
            zIndex: z.number().int().min(1).max(80).optional().default(12),
            parallaxRole: z.enum(["city", "figure", "none"]).optional().default("none"),
            /** `outline` (real silhouette-following decorative outline + optional shadow, works for both image cutouts and text) comes from collageTextFields.shape below. */
            ...collageTextFields.shape,
          }),
        )
        .max(12)
        .default([]),
    ),
    ctaLabel: z.string().trim().max(80).optional(),
    ctaHref: safeHref.optional(),
    appearance: z.enum(["light", "dark"]).optional(),
    showExtras: z.boolean().optional().default(false),
    /** viewport = single-screen hero (nav to other pages). parallax = Russian-style scroll scene. */
    scrollMode: z.enum(["viewport", "parallax"]).optional().default("parallax"),
    /** false = use titleLogo image (May Lècor circle seal); true = CircularBrandRing text. */
    titleAsText: z.boolean().optional().default(false),
    /** Typography for the editable name inside the circle. */
    titleTextFontFamily: z.string().trim().max(120).optional().default("Impact"),
    titleTextFontSize: z.number().min(6).max(240).optional().default(14),
    titleTextFontWeight: z.number().int().min(400).max(900).optional().default(900),
    titleTextLetterSpacing: z.number().min(-0.05).max(0.5).optional().default(0.12),
    titleTextLineHeight: z.number().min(0.8).max(2).optional().default(1.15),
    titleTextColor: z.string().trim().max(40).optional().default("#ffffff"),
    /** Natural editor/published hero height; can be overridden per device. */
    sectionMinHeightPx: z.number().int().min(360).max(1800).optional().default(720),
    /** Embedded May footer spacing; editor can resize this without affecting the hero artboard. */
    embeddedFooterPaddingTop: z.number().int().min(8).max(160).optional().default(20),
    embeddedFooterPaddingBottom: z.number().int().min(8).max(160).optional().default(20),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }).superRefine(validateCollagePresentationOverrides),
  "kdirection-home": z.object({
    /**
     * "classic" = the original Wix-clone collage home (yellow pill nav, scattered
     * photo collage). "flight" = the real live K-Direction Airlines / KD001 /
     * boarding-pass / 3D-cabin home (www.k-direction.com today) — now editable
     * through these same props instead of the hardcoded project-id branch that
     * used to live in site-renderer.tsx.
     */
    layout: z.enum(["classic", "flight"]).optional().default("classic"),
    flight: z
      .object({
        airlineName: z.string().trim().max(60).default("K-Direction Airlines"),
        flightCode: z.string().trim().max(20).default("KD001"),
        headerBrand: z.string().trim().max(40).default("K↗ DIRECTION"),
        headlineLine1: z.string().trim().max(40).default("Taking"),
        headlineLine2: z.string().trim().max(40).default("flight."),
        navLabelLabel: z.string().trim().max(40).default("Artists"),
        navLabelHref: safeHref.default("https://www.k-direction.com/about"),
        navLabelText: z.string().trim().max(40).default("Label"),
        navContactLabel: z.string().trim().max(40).default("Contact ↗"),
        navContactHref: safeHref.default("https://www.k-direction.com/contact"),
        heroWindowImage: imageUrl.default("/templates/maylecor/portrait.jpg"),
        heroWindowAlt: z.string().trim().max(120).default("May Lècor"),
        boardingArtistName: z.string().trim().max(80).default("May Lècor"),
        boardingRoute: z.string().trim().max(80).default("New York → Dakar"),
        boardingSubtitle: z.string().trim().max(120).default("Artist introduction　 ·　 K-Direction"),
        boardingPrimaryLabel: z.string().trim().max(60).default("Enter May’s world ↗"),
        boardingPrimaryHref: safeHref.default("https://www.maylecor.com/"),
        boardingSecondaryLabel: z.string().trim().max(60).default("Explore May’s artist profile ↓"),
        departuresLabel: z.string().trim().max(60).default("Departures　 /　 Artist roster"),
        bookingEmail: z.string().trim().max(120).default("Bookings@k-direction.com"),
        bookingLabel: z.string().trim().max(60).default("Booking enquiries ↗"),
        artistKicker: z.string().trim().max(60).default("K Direction artist roster"),
        pressImage: imageUrl.default("/templates/maylecor/press-photoshoot.png"),
        pressImageAlt: z.string().trim().max(160).default("May Lècor in a pink dress against a wall of roses"),
        pressCaption: z.string().trim().max(80).default("May Lècor · Press photography"),
        artistBio: z
          .string()
          .trim()
          .max(600)
          .default(
            "A New York African love story. May Lècor brings her West African roots and New York upbringing into her music and visual work.",
          ),
        artistLinks: z
          .array(z.object({ label: z.string().trim().max(40), href: safeHref }))
          .max(6)
          .default([
            { label: "Music ↗", href: "https://www.maylecor.com/music" },
            { label: "Press ↗", href: "https://www.maylecor.com/press" },
            { label: "Book May ↗", href: "mailto:Bookings@k-direction.com" },
          ]),
        footerTagline: z.string().trim().max(80).default("Independent record label"),
        footerLinkLabel: z.string().trim().max(60).default("Artist news →"),
        footerLinkHref: safeHref.default("https://www.maylecor.com/updates"),
        /** Saved cabin space. Parsed at render time; invalid values fall back to the default aircraft. */
        space: z.unknown().optional(),
      })
      .optional(),
    brandLine1: z.string().trim().max(12).default("K"),
    brandLine2: z.string().trim().max(40).default("DIRECTION"),
    showMirrorLogo: z.boolean().optional().default(true),
    mission: z.string().trim().max(400).default(""),
    backgroundImage: imageUrl.optional().default(""),
    /** Exact Wix multi-radial CSS gradient (editable). */
    backgroundCss: z.string().trim().max(4000).optional().default(""),
    showOverlay: z.boolean().optional().default(false),
    overlayOpacity: z.number().min(0).max(0.9).optional().default(0),
    gradientFrom: z.string().trim().max(40).default("#f8bcfa"),
    gradientVia: z.string().trim().max(40).default("#c9c6ff"),
    gradientTo: z.string().trim().max(40).default("#93c3ff"),
    logoColor: z.string().trim().max(40).optional().default("#FFFFFF"),
    logoMirrorColor: z.string().trim().max(40).optional().default("#F5C4B8"),
    displayFont: z.string().trim().max(80).optional().default("Oswald"),
    navButtonBg: z.string().trim().max(40).optional().default("#FFF86B"),
    logoImage: imageUrl.optional().default(""),
    showHomeIcon: z.boolean().optional().default(true),
    showArrows: z.boolean().optional().default(true),
    featuredArtistName: z.string().trim().max(80).default(""),
    featuredArtistImage: imageUrl.optional().default(""),
    featuredArtistHref: safeHref.default("/artists"),
    newsCardLabel: z.string().trim().max(40).default("News"),
    newsCardHref: safeHref.default("/news"),
    brandCardLabel: z.string().trim().max(40).default("K-DIRECTION"),
    brandCardHref: safeHref.default("/about"),
    collagePhotos: z
      .array(
        z.object({
          src: imageUrl,
          alt: z.string().trim().max(80).optional().default(""),
          href: safeHref.optional().default(""),
          rotate: z.number().min(-60).max(60).default(0),
          topPct: z.number().min(-20).max(120).default(10),
          leftPct: z.number().min(-20).max(120).default(10),
          widthPct: z.number().min(6).max(55).default(16),
          zIndex: z.number().int().min(1).max(50).optional().default(3),
          /** Per-device layout overrides — edit in tablet/phone preview, publish responsively. */
          tablet: z
            .object({
              rotate: z.number().min(-60).max(60).optional(),
              topPct: z.number().min(-20).max(120).optional(),
              leftPct: z.number().min(-20).max(120).optional(),
              widthPct: z.number().min(6).max(55).optional(),
              zIndex: z.number().int().min(1).max(50).optional(),
              hidden: z.boolean().optional(),
            })
            .optional(),
          mobile: z
            .object({
              rotate: z.number().min(-60).max(60).optional(),
              topPct: z.number().min(-20).max(120).optional(),
              leftPct: z.number().min(-20).max(120).optional(),
              widthPct: z.number().min(6).max(55).optional(),
              zIndex: z.number().int().min(1).max(50).optional(),
              hidden: z.boolean().optional(),
            })
            .optional(),
        }),
      )
      .max(12)
      .optional()
      .default([]),
    navLinks: navLinksArraySchema.default([]),
    navSize: z.enum(["compact", "comfortable", "large", "fullscreen"]).optional().default("comfortable"),
    navScale: z.number().min(0.7).max(2.2).optional().default(1),
    navLayout: z.enum(["top", "side"]).optional().default("top"),
    socialLinks: socialLinksSchema.default([]),
    footerText: z.string().trim().max(160).default(""),
    motionEnabled: z.boolean().optional().default(true),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
  /**
   * OUEST — "The House" portal (brand/editorial home), first real slice of the
   * sixth flagship acceptance project. See `lib/create/ouest-defaults.ts` for the
   * full scope note: this is the manual-acceptance-project slice only, on the
   * section-props model, not yet the KCD Editorial Canvas the full gate calls for.
   */
  "ouest-house": z.object({
    brandName: z.string().trim().max(40).default("OUEST"),
    kicker: z.string().trim().max(80).default("Indigenous African fashion"),
    volumeLabel: z.string().trim().max(40).default("Volume 01 / Cloth"),
    mission: z
      .string()
      .trim()
      .max(400)
      .default(
        "OUEST is a living fashion magazine — editorial pages that turn, open onto real craft and real product, not a flattened scroll of photographs.",
      ),
    spreads: z
      .array(
        z.object({
          tag: z.string().trim().max(60).default(""),
          title: z.string().trim().max(120).default(""),
          copy: z.string().trim().max(600).default(""),
          sourceLabel: z.string().trim().max(80).optional(),
          sourceHref: safeHref.optional(),
          productLabel: z.string().trim().max(80).optional(),
          productHref: safeHref.optional(),
          heroImage: imageUrl.optional().default(""),
          heroAlt: z.string().trim().max(160).optional().default(""),
        }),
      )
      .max(12)
      .default([]),
    hidden: z.boolean().optional(),
  }),
  "kdirection-page": z.object({
    title: z.string().trim().min(1).max(120),
    subtitle: z.string().trim().max(240).optional().default(""),
    body: z.string().trim().max(4000).default(""),
    heroImage: imageUrl.optional().default(""),
    backgroundImage: imageUrl.optional().default(""),
    backgroundCss: z.string().trim().max(4000).optional().default(""),
    showOverlay: z.boolean().optional().default(false),
    overlayOpacity: z.number().min(0).max(0.9).optional().default(0.35),
    displayFont: z.string().trim().max(80).optional().default("Oswald"),
    navButtonBg: z.string().trim().max(40).optional().default("#FFF86B"),
    ctaLabel: z.string().trim().max(80).optional().default(""),
    ctaHref: safeHref.optional().default(""),
    navLinks: navLinksArraySchema.default([]),
    navSize: z.enum(["compact", "comfortable", "large", "fullscreen"]).optional().default("comfortable"),
    navScale: z.number().min(0.7).max(2.2).optional().default(1),
    navLayout: z.enum(["top", "side"]).optional().default("top"),
    socialLinks: socialLinksSchema.default([]),
    footerText: z.string().trim().max(160).default(""),
    hidden: z.boolean().optional(),
    deviceOverrides: deviceOverridesSchema,
  }),
} as const;

export const websiteSectionSchema = z
  .object({
    id: z.string().trim().min(1).max(80).optional(),
    type: sectionTypeSchema,
    props: z.record(z.string(), z.unknown()),
    // ── Phase 3 native aesthetic capability extensions ──
    // All fields are optional and additive. Existing sections need no migration.
    /** Structured declarative motion specs for this section (EXT-WD-001). */
    motion: sectionMotionSchema,
    /** Accessibility metadata for cases where semantic HTML alone is insufficient (EXT-WD-003). */
    a11y: sectionA11ySchema.optional(),
    /** Device-level responsive visibility rules (EXT-WD-004). */
    visibility: responsiveVisibilitySchema,
    /** Data binding to Kebu-owned objects — products, collections, events, posts, business (EXT-WD-005). */
    dataBinding: dataBindingSchema,
    /** Declarative interaction primitive for this section (EXT-WD-007). */
    interaction: sectionInteractionSchema,
  })
  .superRefine((val, ctx) => {
    const schema = sectionPropsSchemas[val.type];
    const parsed = schema.safeParse(val.props);
    if (!parsed.success) {
      ctx.addIssue({
        code: "custom",
        message: `Invalid props for section type ${val.type}: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
        path: ["props"],
      });
    }
  });

export const websitePageSchema = z.object({
  slug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(60),
  title: z.string().trim().min(1).max(120),
  sections: z.array(websiteSectionSchema).min(1).max(40),
  /**
   * Phase 3 — Independent device compositions (EXT-WD-002).
   * Shared semantic section data + optional per-device section ordering/visibility.
   * Desktop is always canonical. Tablet/mobile can reorder or hide sections.
   */
  deviceLayouts: pageDeviceLayoutsSchema,
});

export const websiteDefinitionSchema = z.object({
  schemaVersion: z.literal("website-v1"),
  title: z.string().trim().min(1).max(120),
  theme: themeSchema,
  seo: siteSeoSchema.optional(),
  pages: z.array(websitePageSchema).min(1).max(20),
});

export type WebsiteDefinition = z.infer<typeof websiteDefinitionSchema>;
export type ThemeTokens = z.infer<typeof themeSchema>;

// Synthetic site-chrome section ids (lib/create/site-chrome.ts: CHROME_HEADER_ID /
// CHROME_FOOTER_ID). Inlined here, not imported, to avoid a site-chrome.ts <-> this
// module import cycle (site-chrome.ts imports sectionPropsSchemas/WebsiteDefinition
// from here). composePageSectionsWithChrome() stamps the SAME header/footer section
// (same id) onto every page by design, so these two ids are expected to repeat once
// per page and must be exempt from the otherwise-site-wide duplicate-id check below.
// Found via real end-to-end verification: previously, go-live rejected every
// multi-page site that had site chrome enabled (nav/footer) with
// "Duplicate section id: kebu-chrome-header" — i.e. the ordinary, default case for
// any template with more than one page — making Publish impossible for them.
const CHROME_SECTION_IDS = new Set(["kebu-chrome-header", "kebu-chrome-footer"]);

export function validateWebsiteDefinition(input: unknown): {
  ok: true;
  data: WebsiteDefinition;
} | { ok: false; error: string; issues?: unknown } {
  const parsed = websiteDefinitionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Website schema validation failed.", issues: parsed.error.flatten() };
  }

  const ids = new Set<string>();
  const slugs = new Set<string>();
  for (const page of parsed.data.pages) {
    if (slugs.has(page.slug)) {
      return { ok: false, error: `Duplicate page slug: ${page.slug}` };
    }
    slugs.add(page.slug);
    for (const section of page.sections) {
      if (section.id && !CHROME_SECTION_IDS.has(section.id)) {
        if (ids.has(section.id)) return { ok: false, error: `Duplicate section id: ${section.id}` };
        ids.add(section.id);
      }
      // Sanitize: reject script-like content in text fields
      const blob = JSON.stringify(section.props);
      if (containsUnsafeSiteContent(blob)) {
        return { ok: false, error: "Unsafe content detected in section props." };
      }
    }
  }
  return { ok: true, data: parsed.data };
}

export const createWebsiteBriefSchema = z.object({
  experience:z.enum(["traditional","immersive","hybrid"]).optional(),
  mode: z.enum(["blank", "template", "ai", "photos"]),
  /** Optional — link a Kebu ID business later from Business or project settings. */
  businessId: z.string().uuid().optional(),
  businessName: z.string().trim().min(1).max(120),
  category: z.string().trim().min(1).max(80),
  description: z.string().trim().min(10).max(1000),
  countryCode: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/),
  locale: z.string().trim().min(2).max(12).default("en"),
  desiredPages: z.array(z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(40)).max(8).default([]),
  visualDirection: z.string().trim().max(240).optional(),
  templateSlug: z.string().trim().max(80).optional(),
  /** A4 — public image URLs from draft photo upload (required when mode is photos). */
  photoUrls: z
    .array(
      z.union([
        z.string().trim().url().max(500),
        z
          .string()
          .trim()
          .max(500)
          .regex(/^\/[a-zA-Z0-9._\-/]+$/),
      ]),
    )
    .max(8)
    .optional(),
  /**
   * Build It For Me style/mood references — a customer's own uploaded
   * screenshot(s) of a site or design they like. Used ONLY for Yande's
   * visual direction (palette/typography/mood/layout feel); never copied
   * as literal content, layout, or text. Deliberately a separate field
   * from photoUrls, which supplies real content media placed into the
   * site as-is. Capped at 4, mirroring lib/generation/reference-images.ts's
   * own limit so both multimodal paths behave the same way to a customer.
   */
  styleReferenceUrls: z
    .array(
      z.union([
        z.string().trim().url().max(500),
        z.string().trim().max(500).regex(/^\/[a-zA-Z0-9._\-/]+$/),
      ]),
    )
    .max(4)
    .optional(),
  subdomain: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .min(3)
    .max(48)
    .optional(),
});

export type CreateWebsiteBrief = z.infer<typeof createWebsiteBriefSchema>;

/** Optional instruction when improving an existing draft site with AI. */
export const aiImproveBriefSchema = z.object({
  /**
   * A5 redesign · A6 page/section · A7 rewrite copy · A8 convert/mobile.
   * Modes shape the default instruction when the user picks a chip.
   */
  mode: z.enum(["redesign", "page", "rewrite", "convert", "free"]).optional().default("free"),
  instruction: z
    .string()
    .trim()
    .max(800)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  focusSectionTypes: z
    .array(sectionTypeSchema)
    .max(8)
    .optional(),
  /** Target page slug for A6 generate/rewrite on one page. */
  focusPageSlug: z.string().trim().max(80).optional(),
  /** Optional exact Builder selection so Yande can operate on the thing the user clicked. */
  focusElement: z
    .object({
      sectionId: z.string().trim().min(1).max(120),
      elementId: z.string().trim().min(1).max(120),
      kind: z.enum(["text", "image", "cutout", "background", "control"]),
      label: z.string().trim().min(1).max(120),
      device: z.enum(["desktop", "tablet", "mobile"]).optional(),
    })
    .optional(),
});

export type AiImproveBrief = z.infer<typeof aiImproveBriefSchema>;
