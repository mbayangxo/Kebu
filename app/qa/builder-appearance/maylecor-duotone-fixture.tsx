"use client";

/**
 * Real-browser QA fixture for Stage A item 4's duotone photo-grading capability
 * (docs/KEBU_DEFERRED_ITEMS_LEDGER.md D72/D74/D80/D81) — the Behance reference's two-color
 * collage look, previously entirely absent from this component (no schema field, no filter, no
 * inspector control). Renders the SAME real May Lècor photo cutout
 * (decorative-cutout-gold-portrait.png, see decorative-cutouts-PROVENANCE.md) three times through
 * the real LegallyBlondeHeroLayout renderer, side by side, so a real browser pixel-sampling test
 * can prove the effect is genuinely applied rather than just present as an unused style string:
 *   - "off": duotone disabled — the plain photo.
 *   - "warm": a true warm two-color map (near-black shadow, warm highlight) at full intensity.
 *   - "grayscale-check": shadow #000000 / highlight #ffffff at full intensity — mathematically
 *     this must desaturate the photo to near-zero saturation, which is the strongest possible
 *     proof this is a real luminance-based duotone transform and not a color overlay/tint.
 */
import { LegallyBlondeHeroLayout, type ExtraCutout } from "@/app/components/create/legally-blonde-layout";
import { defaultCutoutCollageProps } from "@/lib/create/legally-blonde-defaults";

const PHOTO = "/templates/maylecor/decorative-cutout-gold-portrait.png";

function cutout(id: string, leftPct: number, duotone: ExtraCutout["duotone"]): ExtraCutout {
  return { id, src: PHOTO, alt: "May Lècor", topPct: 8, leftPct, widthPct: 28, rotate: 0, zIndex: 20, parallaxRole: "none", duotone };
}

const extraCutouts: ExtraCutout[] = [
  cutout("duotone-off", 2, { enabled: false, shadowColor: "#1a0b14", highlightColor: "#ffe6c7", intensity: 100 }),
  cutout("duotone-warm", 35, { enabled: true, shadowColor: "#1a0b14", highlightColor: "#ffe6c7", intensity: 100 }),
  cutout("duotone-grayscale-check", 68, { enabled: true, shadowColor: "#000000", highlightColor: "#ffffff", intensity: 100 }),
];

export const maylecorDuotoneFixtureIds = { off: "duotone-off", warm: "duotone-warm", grayscaleCheck: "duotone-grayscale-check" };

export function MaylecorDuotoneFixture() {
  return (
    <section aria-label="May Lècor duotone grading fixture" data-testid="maylecor-duotone-fixture" style={{ position: "relative", minHeight: 420 }}>
      <LegallyBlondeHeroLayout
        props={{
          ...defaultCutoutCollageProps(),
          title: "May Lècor", subtitle: "", titleAsText: true, backgroundHidden: true,
          extraCutouts,
        }}
        fillCanvas={false}
      />
    </section>
  );
}
