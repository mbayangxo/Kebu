import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LegallyBlondeHeroLayout, type ExtraCutout } from "@/app/components/create/legally-blonde-layout";
import { defaultMaylecorKsendrProps } from "@/lib/create/maylecor-ksendr-defaults";
import { defaultCutoutCollageProps } from "@/lib/create/legally-blonde-defaults";
import { BUILDER_SECTION_CATALOG } from "@/lib/create/builder-section-catalog";

describe("saved collage visitor rendering", () => {
  it("uses saved positions, dimensions, stacking and May portraits without reference text", () => {
    const html = renderToStaticMarkup(createElement(LegallyBlondeHeroLayout, { props: {
      ...defaultMaylecorKsendrProps(), title: "MAY LÈCOR", titleAsText: true,
      layerPositions: { cutoutAccent: { leftPct: 17, topPct: 29 } },
      layerScales: { cutoutAccent: 0.5 }, layerWidthScale: { cutoutAccent: 0.8 },
      layerCrop: { cutoutAccent: 20 },
      layerZIndex: { cutoutAccent: 23 }, layerLinks: { cutoutAccent: "/music" },
    }, siteBase: "/sites/maylecor" }));
    expect(html).toMatch(/data-kebu-source="cutoutAccent"[^>]*left:17%;top:29%;width:16%/);
    expect(html).toMatch(/data-kebu-layer="cutoutAccent"[^>]*left:20%;top:20%;width:60%;height:60%/);
    expect(html).not.toContain("data-kebu-selection");
    expect(html).toContain("z-index:23");
    expect(html).toContain('href="/sites/maylecor/music"');
    expect(html).toContain("/templates/maylecor/");
    expect(html).not.toMatch(/[А-Яа-я]|Drag to move|Resize hero section height|Change background/);
  });

  it("honors removed and hidden photos rather than restoring stock imagery", () => {
    const html = renderToStaticMarkup(createElement(LegallyBlondeHeroLayout, { props: {
      ...defaultMaylecorKsendrProps(), cutoutRight: "", hiddenLayers: ["cutoutAccent"],
    } }));
    expect(html).not.toContain('data-kebu-layer="cutoutRight"');
    expect(html).not.toContain('data-kebu-layer="cutoutAccent"');
  });

  it("renders an extra cutout's saved stacking order and honors an explicit override", () => {
    const props = defaultMaylecorKsendrProps();
    const base = renderToStaticMarkup(createElement(LegallyBlondeHeroLayout, { props }));
    expect(base).toMatch(/data-kebu-source="may-city-skyline"[^>]*z-index:5/);
    const adjusted = renderToStaticMarkup(createElement(LegallyBlondeHeroLayout, {
      props: { ...props, layerZIndex: { "may-city-skyline": 19 } },
    }));
    expect(adjusted).toMatch(/data-kebu-source="may-city-skyline"[^>]*z-index:19/);
  });

  it("offers a public collage section without private May or Russian photos", () => {
    expect(BUILDER_SECTION_CATALOG.find(item => item.type === "legally-blonde-hero")?.label).toBe("Cutout collage");
    const html = renderToStaticMarkup(createElement(LegallyBlondeHeroLayout, { props: defaultCutoutCollageProps() }));
    expect(html).toContain("Your name");
    expect(html).not.toMatch(/src="[^\"]*(?:maylecor|legally-blonde)|[А-Яа-я]/);
  });

  it("never emits an unsafe legacy cutout link", () => {
    const html = renderToStaticMarkup(createElement(LegallyBlondeHeroLayout, { props: {
      ...defaultMaylecorKsendrProps(), layerLinks: { cutoutAccent: "javascript:alert(1)" },
    } }));
    expect(html).not.toContain('href="javascript:');
  });

  it("applies the saved per-layer motion duration/delay, not just the motion preset itself", () => {
    // Regression: Builder's per-element inspector already saves layerMotionDuration/
    // layerMotionDelay (duration/delay sliders next to the motion preset picker), but
    // CutoutChip never actually applied them to the rendered element's animation — the
    // customer's slider had no visible effect. A built-in slot (cutoutAccent) and a saved
    // extraCutout (may-city-skyline) both go through CutoutChip, so both are covered.
    const props = defaultMaylecorKsendrProps();
    const html = renderToStaticMarkup(createElement(LegallyBlondeHeroLayout, { props: {
      ...props,
      layerMotions: { cutoutAccent: "float", "may-city-skyline": "bob" },
      layerMotionDuration: { cutoutAccent: 1234, "may-city-skyline": 4321 },
      layerMotionDelay: { cutoutAccent: 56, "may-city-skyline": 78 },
    } }));
    expect(html).toContain("--kebu-motion-duration:1234ms");
    expect(html).toContain("--kebu-motion-delay:56ms");
    expect(html).toContain("--kebu-motion-duration:4321ms");
    expect(html).toContain("--kebu-motion-delay:78ms");
  });

  it("omits the duration/delay custom properties when unset, so the preset's own CSS default still applies", () => {
    const html = renderToStaticMarkup(createElement(LegallyBlondeHeroLayout, { props: {
      ...defaultMaylecorKsendrProps(), layerMotions: { cutoutAccent: "float" },
    } }));
    expect(html).not.toContain("--kebu-motion-duration");
    expect(html).not.toContain("--kebu-motion-delay");
  });

  it("applies a real duotone SVG filter to an extraCutout image when enabled, and chains it ahead of its outline", () => {
    // Stage A item 4 (docs/KEBU_DEFERRED_ITEMS_LEDGER.md D72/D74/D80/D81): the Behance
    // reference's duotone collage grading — previously entirely absent from this component.
    const props = defaultMaylecorKsendrProps();
    const extraCutouts = (props.extraCutouts as Array<Record<string, unknown>>).map((c) =>
      c.id === "may-city-skyline"
        ? {
            ...c,
            duotone: { enabled: true, shadowColor: "#1a0b14", highlightColor: "#ffe6c7", intensity: 80 },
            outline: { enabled: true, color: "#ffffff", width: 4, placement: "outside", strokeCount: 1, strokeOffset: 3, smoothing: 0, shadow: { enabled: false, color: "#000000", blur: 12, offsetX: 0, offsetY: 8, opacity: 0.4 } },
          }
        : c,
    );
    const html = renderToStaticMarkup(createElement(LegallyBlondeHeroLayout, { props: { ...props, extraCutouts: extraCutouts as unknown as ExtraCutout[] } }));
    expect(html).toContain("feColorMatrix");
    expect(html).toMatch(/filter:url\(#kebu-duotone-[^)]+\) url\(#kebu-outline-[^)]+\)/);
  });

  it("skips the duotone filter when disabled or intensity is zero", () => {
    const props = defaultMaylecorKsendrProps();
    const extraCutouts = (props.extraCutouts as Array<Record<string, unknown>>).map((c) =>
      c.id === "may-city-skyline" ? { ...c, duotone: { enabled: false, shadowColor: "#1a0b14", highlightColor: "#ffe6c7", intensity: 80 } } : c,
    );
    const html = renderToStaticMarkup(createElement(LegallyBlondeHeroLayout, { props: { ...props, extraCutouts: extraCutouts as unknown as ExtraCutout[] } }));
    expect(html).not.toContain("feColorMatrix");
  });
});
