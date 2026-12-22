import { describe, expect, it } from "vitest";
import {
  cutoutHrefToPageSlug,
  isExternalCutoutHref,
  normalizeCutoutHref,
  resolveCutoutHref,
} from "@/lib/create/cutout-links";
import { buildDefinitionFromProjectParts } from "@/lib/create/editor-definition";
import { validateWebsiteDefinition } from "@/lib/create/website-schema";
import { applySiteChromeToDefinition, defaultSiteChrome } from "@/lib/create/site-chrome";

describe("cutout-links", () => {
  it("resolves internal page slugs against site base", () => {
    expect(resolveCutoutHref("about", "/sites/maylecor")).toBe("/sites/maylecor/about");
    expect(resolveCutoutHref("/mays-world", "/sites/maylecor")).toBe("/sites/maylecor/mays-world");
  });

  it("keeps external URLs unchanged", () => {
    expect(resolveCutoutHref("https://open.spotify.com/artist/1", "/sites/maylecor")).toBe(
      "https://open.spotify.com/artist/1",
    );
    expect(isExternalCutoutHref("https://example.com")).toBe(true);
  });

  it("extracts page slug from href", () => {
    expect(cutoutHrefToPageSlug("press")).toBe("press");
    expect(cutoutHrefToPageSlug("/mayjor-good")).toBe("mayjor-good");
    expect(cutoutHrefToPageSlug("https://x.com")).toBeNull();
  });

  it("normalizes whitespace", () => {
    expect(normalizeCutoutHref("  /about  ")).toBe("/about");
  });
});

describe("multipage publish snapshot", () => {
  it("builds and validates a multi-page definition for go-live", () => {
    const pages = [
      { id: "p-home", slug: "home", title: "Home", sort_order: 0 },
      { id: "p-about", slug: "about", title: "About", sort_order: 1 },
      { id: "p-press", slug: "press", title: "Press", sort_order: 2 },
    ];
    const sections = [
      {
        id: "s-hero",
        page_id: "p-home",
        section_type: "legally-blonde-hero",
        sort_order: 0,
        props: {
          title: "MAY LECOR",
          subtitle: "Artist",
          backgroundLayer: "/templates/maylecor/may-cutout-full.jpg",
          titleLogo: "",
          cutoutLeft: "/templates/maylecor/may-cutout-full.jpg",
          cutoutRight: "/templates/maylecor/may-cutout-full.jpg",
          cutoutAccent: "/templates/maylecor/may-cutout-full.jpg",
          macbook: "/templates/legally-blonde/macbook.png",
          heroPhoto: "/templates/maylecor/may-cutout-full.jpg",
          layerLinks: { cutoutLeft: "about", cutoutRight: "press" },
        },
      },
      {
        id: "s-about",
        page_id: "p-about",
        section_type: "text",
        sort_order: 0,
        props: { heading: "About May", body: "Bio copy." },
      },
      {
        id: "s-press",
        page_id: "p-press",
        section_type: "text",
        sort_order: 0,
        props: { heading: "Press", body: "Press kit." },
      },
    ];

    const definition = buildDefinitionFromProjectParts(
      { title: "May Lecor", theme: undefined, seo: null },
      pages,
      sections,
    );

    expect(definition.pages).toHaveLength(3);
    expect(definition.pages.map((p) => p.slug)).toEqual(["home", "about", "press"]);
    expect(definition.pages[0]?.sections[0]?.props.layerLinks).toEqual({
      cutoutLeft: "about",
      cutoutRight: "press",
    });

    const validated = validateWebsiteDefinition(definition);
    expect(validated.ok).toBe(true);
  });

  // Regression: found via a real end-to-end signup -> template -> edit -> publish
  // browser run (not a mocked fixture). Any ordinary multi-page site that keeps the
  // default universal site chrome (header/footer nav, the common case — unlike the
  // embedded-nav "legally-blonde-hero" fixture above, which skips chrome entirely)
  // used to fail go-live validation outright with "Duplicate section id:
  // kebu-chrome-header", because applySiteChromeToDefinition() stamps the SAME
  // header/footer section id onto every page by design, and
  // validateWebsiteDefinition() treated section ids as unique across the whole site
  // rather than per page. This made Publish impossible for the default, most common
  // real site shape (more than one page, default chrome on). See
  // lib/create/website-schema.ts's CHROME_SECTION_IDS exemption.
  it("validates a multi-page site that uses the default, non-embedded site chrome (header/footer repeated on every page)", () => {
    const pages = [
      { id: "p-home", slug: "home", title: "Home", sort_order: 0 },
      { id: "p-about", slug: "about", title: "About", sort_order: 1 },
      { id: "p-contact", slug: "contact", title: "Contact", sort_order: 2 },
    ];
    const sections = [
      {
        id: "s-hero",
        page_id: "p-home",
        section_type: "hero",
        sort_order: 0,
        props: { heading: "Welcome", subheading: "A real multi-page site." },
      },
      {
        id: "s-about",
        page_id: "p-about",
        section_type: "text",
        sort_order: 0,
        props: { heading: "About us", body: "Bio copy." },
      },
      {
        id: "s-contact",
        page_id: "p-contact",
        section_type: "text",
        sort_order: 0,
        props: { heading: "Contact", body: "Reach us." },
      },
    ];

    const definition = buildDefinitionFromProjectParts(
      { title: "Real Multi-Page Site", theme: undefined, seo: null },
      pages,
      sections,
    );

    const withChrome = applySiteChromeToDefinition(definition, defaultSiteChrome("Real Multi-Page Site"));
    expect(withChrome.pages).toHaveLength(3);
    // Every page genuinely carries its own copy of the header/footer section, by design.
    for (const page of withChrome.pages) {
      expect(page.sections.some((s) => s.type === "navigation")).toBe(true);
      expect(page.sections.some((s) => s.type === "footer")).toBe(true);
    }

    const validated = validateWebsiteDefinition(withChrome);
    expect(validated.ok).toBe(true);
  });
});
