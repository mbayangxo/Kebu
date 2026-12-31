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
    outline: { enabled: true, color: "#ffffff", width: 5, placement: "outside", strokeCount: 1, strokeOffset: 3, smoothing: 1, shadow: { enabled: true, color: "#000000", blur: 16, offsetX: 0, offsetY: 6, opacity: 0.35 } },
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
    topPct: 24,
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
    outline: { enabled: true, color: "#ff1f7a", width: 6, placement: "outside", strokeCount: 1, strokeOffset: 3, smoothing: 1.5, shadow: { enabled: false, color: "#000000", blur: 12, offsetX: 0, offsetY: 8, opacity: 0.4 } },
  },
  {
    id: "decorative-pink-portrait-caption",
    kind: "text",
    src: "",
    text: "dress rehearsal",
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
          layerMotions: { "decorative-gold-portrait": "float", "decorative-pink-portrait": "bob" },
          layerMotionDuration: { "decorative-gold-portrait": 2600, "decorative-pink-portrait": 4100 },
          layerMotionDelay: { "decorative-gold-portrait": 150, "decorative-pink-portrait": 400 },
        }}
        fillCanvas={false}
      />
    </section>
  );
}
