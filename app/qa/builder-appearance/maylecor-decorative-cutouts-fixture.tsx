"use client";

/**
 * Real-browser QA fixture for the Behance reference's "small floating photo-cutout decoration
 * with handwritten-style caption" technique (docs/KEBU_DEFERRED_ITEMS_LEDGER.md D72/D74/D80/D81
 * — item 2 of the Stage A open list, now built against the real
 * LegallyBlondeHeroLayout/LegallyBlondeEditCanvas system per the owner's D81 reconciliation, not
 * the retired /dev-maylecor-motion demo page).
 *
 * Investigation first (see the commit this fixture ships with): the engine already supported
 * almost all of this —`extraCutouts` already renders a real photo cutout (`kind` omitted/"image")
 * with a real silhouette outline (`outline`), and a separate caption as its own `kind:"text"`
 * entry (CollageTextLayer, including the "handwriting" font family) — plus a real CSS-class-driven
 * ambient-motion system (`layerMotions`) already wired into CutoutChip. The one real gap this
 * round found and fixed in the same commit: `layerMotionDuration`/`layerMotionDelay` were saved
 * and editable in the Builder inspector but never actually applied to the rendered animation.
 *
 * This fixture renders two real May Lècor photo cutouts (not stock/placeholder art — see
 * public/templates/maylecor/decorative-cutouts-PROVENANCE.md for exactly which artist-supplied
 * photos these are cropped from and how) with real captions and real, distinct per-object
 * motion/duration/delay, so the fix is visible and testable against the actual production
 * component, not a synthetic prop shape.
 */
import { LegallyBlondeHeroLayout, type ExtraCutout } from "@/app/components/create/legally-blonde-layout";
import { defaultCutoutCollageProps } from "@/lib/create/legally-blonde-defaults";

const extraCutouts: ExtraCutout[] = [
  {
    id: "decorative-gold-portrait",
    src: "/templates/maylecor/decorative-cutout-gold-portrait.png",
    alt: "May Lècor, close portrait",
    topPct: 10,
    leftPct: 6,
    widthPct: 16,
    rotate: -4,
    zIndex: 30,
    parallaxRole: "none",
    // Bolder, more confident stroke (owner, 2026-12-31: "it needs to be thick... all over"),
    // a double ring for extra presence, and a color pulled from this cutout's own duotone
    // highlight (warm cream/gold) instead of an arbitrarily-picked plain white.
    outline: { enabled: true, color: "#ffe9c9", width: 9, placement: "outside", strokeCount: 2, strokeOffset: 4, smoothing: 1, pattern: "solid", shadow: { enabled: true, color: "#000000", blur: 16, offsetX: 0, offsetY: 6, opacity: 0.35 } },
    // Collapses the photo's competing skin/hair/background tones into one warm two-tone palette
    // that reads as a deliberate, unified "golden hour" look rather than several separate colors.
    duotone: { enabled: true, shadowColor: "#2a0b14", highlightColor: "#ffe9c9", intensity: 85 },
    // Real non-rectangular artistic frame (owner, 2026-12-31: "the edges able to be different
    // shapes so it looks nice and artistic") — regular rounded scallop bumps on this one.
    frameShape: "scallop",
  },
  {
    id: "decorative-gold-portrait-caption",
    kind: "text",
    src: "",
    text: "backstage, golden hour",
    fontFamily: "handwriting",
    fontSize: 28,
    textColor: "#2a0b1a",
    textAlign: "left",
    // Was 24 — measured and found to overlap the portrait itself at this widthPct/aspect ratio
    // (a real layout bug, not cosmetic: the caption sat directly over the subject's chin),
    // confirmed via a real screenshot before moving it clear of the photo.
    topPct: 39,
    leftPct: 7,
    widthPct: 18,
    zIndex: 31,
  },
  {
    id: "decorative-pink-portrait",
    src: "/templates/maylecor/decorative-cutout-pink-portrait.png",
    alt: "May Lècor, pink fascinator portrait",
    topPct: 48,
    leftPct: 74,
    widthPct: 18,
    rotate: 5,
    zIndex: 30,
    parallaxRole: "none",
    // Bolder stroke, a genuinely different pattern (zigzag, not just a thicker smooth ring — the
    // owner's "square line, zigzag, or a different shape" ask) and a color matched to the page's
    // own accent (#e9006b) rather than the previous arbitrary flat hot-pink pick.
    outline: { enabled: true, color: "#e9006b", width: 9, placement: "outside", strokeCount: 2, strokeOffset: 4, smoothing: 1.5, pattern: "zigzag", shadow: { enabled: false, color: "#000000", blur: 12, offsetX: 0, offsetY: 8, opacity: 0.4 } },
    // Harmonizes this photo's dress/hat/skin/background tones to a pink-forward duotone that
    // reads as one deliberate palette next to the page's own magenta background, rather than
    // several competing pinks and navy polka-dot prints side by side.
    duotone: { enabled: true, shadowColor: "#3a0020", highlightColor: "#ffc3dd", intensity: 80 },
    // A different organic shape from the gold portrait's scallop, so the two stickers read as
    // intentionally varied rather than two copies of the same treatment.
    frameShape: "blob",
  },
  {
    id: "decorative-pink-portrait-caption",
    kind: "text",
    src: "",
    // Replaces the previous placeholder ("dress rehearsal") the owner flagged as making no sense
    // in context — a real caption for a portrait in a pink fascinator and gown.
    text: "today's shade of pink",
    fontFamily: "handwriting",
    fontSize: 26,
    textColor: "#7a0033",
    textAlign: "right",
    topPct: 69,
    leftPct: 68,
    widthPct: 20,
    zIndex: 31,
  },
];

export const maylecorDecorativeCutoutIds = {
  goldPortrait: "decorative-gold-portrait",
  goldCaption: "decorative-gold-portrait-caption",
  pinkPortrait: "decorative-pink-portrait",
  pinkCaption: "decorative-pink-portrait-caption",
};

export function MaylecorDecorativeCutoutsFixture() {
  return (
    <section aria-label="May Lècor decorative cutouts fixture" data-testid="maylecor-decorative-cutouts-fixture" style={{ position: "relative", minHeight: 520 }}>
      <LegallyBlondeHeroLayout
        props={{
          ...defaultCutoutCollageProps(),
          title: "May Lècor",
          subtitle: "",
          titleAsText: true,
          backgroundHidden: true,
          extraCutouts,
          // Real one-directional continuous upward drift (owner, 2026-12-31: "movement is not
          // up and down, just lifting upward — don't rock down"), replacing the previous
          // oscillating float/bob on both stickers.
          layerMotions: { "decorative-gold-portrait": "lift", "decorative-pink-portrait": "lift" },
          // Real scroll-triggered entrance (owner: "these stickers should be animated, fly in
          // while the person scrolls down"), additive to the ambient lift above — each sticker
          // now plays a real one-shot entrance the first time it scrolls into view, then settles
          // into its own continuous ambient lift.
          layerEntrance: { "decorative-gold-portrait": "rise", "decorative-pink-portrait": "slide-left" },
          layerMotionDuration: { "decorative-gold-portrait": 3200, "decorative-pink-portrait": 3800 },
          layerMotionDelay: { "decorative-gold-portrait": 150, "decorative-pink-portrait": 400 },
        }}
        fillCanvas={false}
      />
    </section>
  );
}
