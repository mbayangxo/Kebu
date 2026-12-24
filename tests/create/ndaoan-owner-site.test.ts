import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { ownerGallery, ownerSiteNav } from "@/lib/create/owner-gallery";
import { houseFilms, campaignFrames } from "@/lib/create/house-catalogue";
import { NDAOAN_NAV } from "@/lib/create/ndaoan-site";
import { DKLNS_NAV } from "@/lib/create/dklns-site";

/**
 * Real recovery finding: `/ndaoan-house` (app/ndaoan-house/page.tsx) used to
 * hardcode its own header brand/nav with no way off the page. ownerSiteNav
 * now reads the real saved project's own `navigation` section the same way
 * ownerGallery already read its real gallery content — both through the
 * one shared lookup (findOwnerPortfolioSite), never two separate hacks.
 *
 * No live Supabase credentials exist in this sandbox (local infra only, by
 * design), so every test here exercises the real, honest fallback path —
 * the one this environment always actually takes — with env vars explicitly
 * stubbed empty so the test is deterministic regardless of ambient state.
 */
describe("owner-gallery / owner-site-nav — the real NDAOAN House screening room and header", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("ownerGallery('ndaoan') falls back to the real house catalogue — Last Crossing, Violet Hour, Undertow included, not fabricated", async () => {
    const gallery = await ownerGallery("ndaoan");
    expect(gallery).not.toBeNull();
    expect(gallery!.layout).toBe("cinema");
    expect(gallery!.heading).toBe("NDAOAN House");
    expect(gallery!.items).toEqual(houseFilms);
    const shorts = gallery!.items.filter((i) => i.group === "Shorts").map((i) => i.alt);
    expect(shorts).toEqual(["Last Crossing", "Violet Hour", "Undertow"]);
  });

  it("ownerGallery('dklns') falls back to the real campaign-wall frames", async () => {
    const gallery = await ownerGallery("dklns");
    expect(gallery).not.toBeNull();
    expect(gallery!.layout).toBe("campaign-wall");
    expect(gallery!.items).toEqual(campaignFrames);
  });

  it("ownerSiteNav('ndaoan') falls back to the real NDAOAN_NAV template — the actual 8-page site's own nav, not an ad-hoc list", async () => {
    const nav = await ownerSiteNav("ndaoan");
    expect(nav.brand).toBe("Ndaoan House");
    expect(nav.links).toEqual(NDAOAN_NAV.map((l) => ({ label: l.label, href: l.href })));
    // Every real page from lib/create/ndaoan-site.ts is reachable from this nav.
    for (const slug of ["/films", "/commercials", "/animation", "/photography", "/studio", "/partners", "/contact"]) {
      expect(nav.links.some((l) => l.href === slug)).toBe(true);
    }
  });

  it("ownerSiteNav('dklns') falls back to the real DKLNS_NAV template — the actual 8-page agency site's own nav", async () => {
    const nav = await ownerSiteNav("dklns");
    expect(nav.brand).toBe("DkLNS");
    expect(nav.links).toEqual(DKLNS_NAV.map((l) => ({ label: l.label, href: l.href })));
    for (const slug of ["/artists", "/services", "/creative", "/partners", "/contact"]) {
      expect(nav.links.some((l) => l.href === slug)).toBe(true);
    }
  });
});
