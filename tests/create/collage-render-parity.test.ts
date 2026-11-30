import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LegallyBlondeHeroLayout } from "@/app/components/create/legally-blonde-layout";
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
    // Real May photos, not stock Elle/Legally-Blonde placeholders — real-resized
    // through Next's optimizer (fix: image-optimization-pipeline), so the asset
    // path survives url-encoded inside `/_next/image?url=...` rather than literal.
    expect(html).toContain("/_next/image?url=%2Ftemplates%2Fmaylecor%2F");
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
});
