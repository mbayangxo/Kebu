/**
 * Regression — first-party seed site Heroes are content-sized, not a legacy 80vh default.
 *
 * Root cause: `resolveHeroHeight()` (lib/create/hero-section.ts) deliberately keeps a Hero at the
 * legacy `LEGACY_HERO_HEIGHT` ("80vh") when its stored props carry no `minHeight` — intentional for
 * Heroes that predate the height setting (see hero-section-persistence.test.ts, H1). These first-party
 * seed definitions are not legacy saves; they are current source that simply never set `minHeight`, so
 * every Hero in them silently inherited the near-full-screen fallback even behind a two-line heading
 * and a button — a large blank gap below short content, on both desktop and mobile.
 *
 * The fix is to set `minHeight: "auto"` explicitly on each seed Hero (matching the default a Hero
 * added through the Builder already gets, `NEW_HERO_HEIGHT`), not to change the legacy fallback
 * itself, which other Heroes (and the H1 tests above) rely on keeping.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SiteRenderer } from "@/app/components/create/site-renderer";
import { buildStructuredSiteFromBrief } from "@/lib/create/ai-generate";
import { dklnsWebsiteDefinition } from "@/lib/create/dklns-site";
import { ndaoanWebsiteDefinition } from "@/lib/create/ndaoan-site";
import { rectWebsiteDefinition } from "@/lib/create/rect-site";
import { mayjorGoodWebsiteDefinition } from "@/lib/create/mayjor-good-site";
import type { CreateWebsiteBrief, WebsiteDefinition } from "@/lib/create/website-schema";
import { validateWebsiteDefinition } from "@/lib/create/website-schema";

/** Render a definition's home page the way the live site is served. */
function renderHome(definition: WebsiteDefinition): string {
  const published = validateWebsiteDefinition(definition);
  expect(published.ok, published.ok ? "" : (published as { error: string }).error).toBe(true);
  if (!published.ok) throw new Error(published.error);
  const homeSlug = published.data.pages.find((p) => p.slug === "home")?.slug ?? published.data.pages[0]!.slug;
  return renderToStaticMarkup(
    createElement(SiteRenderer, { definition: published.data, mode: "live", pageSlug: homeSlug }),
  );
}

/** Every `<section data-hero-height="...">` tag on the rendered page. */
function heroTags(html: string): string[] {
  return [...html.matchAll(/<section[^>]*data-hero-height="[^"]*"[^>]*>/g)].map((m) => m[0]);
}

const minimalBrief: CreateWebsiteBrief = {
  mode: "blank",
  businessName: "Floor Site Co",
  category: "retail",
  description: "A generic floor site built with no template, for a new Builder user.",
  countryCode: "SN",
  locale: "en",
  desiredPages: ["home", "shop"],
};

describe("Seed sites: Hero height defaults to content-sized, not the legacy 80vh fallback", () => {
  it("DkLNS home: every Hero is explicit auto (fits content), none fall back to 80vh", () => {
    const tags = heroTags(renderHome(dklnsWebsiteDefinition()));
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) {
      expect(tag).toContain('data-hero-height="auto"');
      expect(tag).not.toContain("min-height");
      expect(tag).not.toContain("min-height:80vh");
    }
  });

  it("Ndaoan home: every Hero is explicit auto (fits content), none fall back to 80vh", () => {
    const tags = heroTags(renderHome(ndaoanWebsiteDefinition()));
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) {
      expect(tag).toContain('data-hero-height="auto"');
      expect(tag).not.toContain("min-height");
    }
  });

  it("RECT home: every Hero is explicit auto (fits content), none fall back to 80vh", () => {
    const tags = heroTags(renderHome(rectWebsiteDefinition()));
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) {
      expect(tag).toContain('data-hero-height="auto"');
      expect(tag).not.toContain("min-height");
    }
  });

  it("Mayjor Good home: every Hero is explicit auto (fits content), none fall back to 80vh", () => {
    const tags = heroTags(renderHome(mayjorGoodWebsiteDefinition()));
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) {
      expect(tag).toContain('data-hero-height="auto"');
      expect(tag).not.toContain("min-height");
    }
  });

  it("Generic floor site (buildStructuredSiteFromBrief, no template): Hero is explicit auto, not 80vh", () => {
    const definition = buildStructuredSiteFromBrief(minimalBrief);
    const tags = heroTags(renderHome(definition));
    expect(tags.length).toBe(1);
    expect(tags[0]).toContain('data-hero-height="auto"');
    expect(tags[0]).not.toContain("min-height");
  });

  it("regression guard: every Hero in the seed definitions carries an explicit minHeight (none rely on the legacy fallback)", () => {
    // This is what the bug actually was: these seeds never set `minHeight` at all, so every one of
    // their Heroes silently took the intentional-but-wrong-here legacy 80vh fallback. A Hero props
    // object with no `minHeight` key is exactly what resolveHeroHeight() treats as "pre-dates the
    // height setting" (see hero-section-persistence.test.ts, H1) — correct for an actually-legacy
    // save, wrong for current first-party source that was simply never updated.
    const definitions = [dklnsWebsiteDefinition(), ndaoanWebsiteDefinition(), rectWebsiteDefinition(), mayjorGoodWebsiteDefinition()];
    for (const definition of definitions) {
      for (const page of definition.pages) {
        for (const section of page.sections) {
          if (section.type !== "hero") continue;
          expect(
            (section.props as Record<string, unknown>).minHeight,
            `${definition.title} / ${page.slug} / ${section.id}`,
          ).toBe("auto");
        }
      }
    }
  });
});
