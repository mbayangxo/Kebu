import { describe, expect, it } from "vitest";
import {
  isUserUploadedSiteAsset,
  normalizeMaylecorRussianHeroProps,
  projectUsesMaylecorRussianLayout,
  remapHeroAssetUrls,
} from "@/lib/create/maylecor-russian-hero";

describe("maylecor-russian-hero", () => {
  it("detects May Lecor layout from May-exclusive sections or portfolio tag", () => {
    expect(projectUsesMaylecorRussianLayout("portfolio:maylecor", [])).toBe(true);
    expect(projectUsesMaylecorRussianLayout(null, ["maylecor-home"])).toBe(true);
    expect(projectUsesMaylecorRussianLayout(null, ["maylecor-music"])).toBe(true);
    expect(projectUsesMaylecorRussianLayout(null, ["hero"])).toBe(false);
  });

  it("does NOT misfire on the shared 'Cutout collage' catalog section", () => {
    // legally-blonde-hero is also BUILDER_SECTION_CATALOG's generic "Cutout
    // collage" section, addable by any founder, and the owner-only
    // "showcase-legally-blonde" demo. Neither is May Lecor's own portfolio,
    // so neither may get her flagship pink canvas, suppressed publish chrome,
    // or the /upgrade-maylecor repair that would inject her brand/content.
    expect(projectUsesMaylecorRussianLayout(null, ["legally-blonde-hero"])).toBe(false);
    expect(
      projectUsesMaylecorRussianLayout(undefined, ["navigation", "legally-blonde-hero", "gallery"]),
    ).toBe(false);
    // An unrelated project's own description must not be misread as May's tag.
    expect(projectUsesMaylecorRussianLayout("A client's own portfolio site", ["legally-blonde-hero"])).toBe(
      false,
    );
  });

  it("remaps Tilda CDN URLs to local Kebu assets", () => {
    const remapped = remapHeroAssetUrls({
      cutoutLeft: "https://static.tildacdn.com/tild6538-3665-4232-b661-376339363635/Group_556.png",
    });
    expect(remapped.cutoutLeft).toBe("/templates/legally-blonde/cutout-left.png");
  });

  it("forces May Lecor cutouts instead of Elle stock when remote or empty", () => {
    const normalized = normalizeMaylecorRussianHeroProps(
      {
        cutoutLeft: "https://static.tildacdn.com/old.png",
        cutoutRight: "",
        backgroundLayer: "https://images.wixstatic.com/photo.jpg",
      },
      "MAY LECOR",
    );
    expect(String(normalized.cutoutLeft)).toMatch(/\/templates\/maylecor\/(may-figure|may-cutout)/);
    expect(String(normalized.cutoutRight)).toContain("/templates/maylecor/portrait");
    expect(String(normalized.backgroundLayer)).toContain("pink-paper-original");
    expect(String(normalized.titleLogo)).toContain("logo-circle-seal");
    expect(normalized.titleAsText).toBe(false);
    expect(normalized.title).toBe("MAY LECOR");
    expect(normalized.scrollMode).toBe("parallax");
    expect(Array.isArray(normalized.navLinks) && normalized.navLinks.length).toBeGreaterThan(0);
    const extras = normalized.extraCutouts as { id: string }[];
    expect(extras.some((e) => e.id === "may-city-skyline")).toBe(true);
    expect(extras.some((e) => e.id === "may-logo-banner")).toBe(false);
  });

  it("replaces Elle stock paths with May cutout on upgrade normalize", () => {
    const normalized = normalizeMaylecorRussianHeroProps(
      {
        cutoutAccent: "/templates/legally-blonde/cutout-accent.png",
        heroPhoto: "/templates/legally-blonde/hero-photo.png",
      },
      "MAY LECOR",
    );
    expect(String(normalized.cutoutAccent)).toMatch(/\/templates\/maylecor\/(may-figure|may-cutout)/);
    expect(String(normalized.heroPhoto)).toContain("/templates/maylecor/portrait");
  });

  it("treats stock /templates/maylecor paths as refreshable (not user uploads)", () => {
    expect(isUserUploadedSiteAsset("/templates/maylecor/may-cutout-full.jpg")).toBe(false);
  });

  it("strips leaked Russian reference text from title/subtitle/brandLabel on normalize", () => {
    // Real strings scraped from the ksendrdesign.ru Tilda source (see
    // legally-blonde-layers.generated.json) — the kind of leaked reference
    // copy a never-upgraded saved project row can still carry.
    const normalized = normalizeMaylecorRussianHeroProps(
      {
        title: "В ЗАКОНЕ",
        brandLabel: "БЛОНДИНКА",
        subtitle: "преобразилась в умную и успешную юристку,",
      },
      "MAY LECOR",
    );
    expect(normalized.title).toBe("MAY LECOR");
    expect(normalized.brandLabel).toBe("MAY LECOR");
    expect(String(normalized.subtitle)).not.toMatch(/[Ѐ-ӿ]/);
    expect(String(normalized.subtitle).length).toBeGreaterThan(0);
  });

  it("preserves a founder's real English/Latin-script title and subtitle", () => {
    const normalized = normalizeMaylecorRussianHeroProps(
      { title: "MAY LÈCOR", subtitle: "Pop artist from Dakar — new single out now." },
      "MAY LECOR",
    );
    expect(normalized.title).toBe("MAY LÈCOR");
    expect(normalized.subtitle).toBe("Pop artist from Dakar — new single out now.");
  });
});
