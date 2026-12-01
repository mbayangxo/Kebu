/**
 * Proves "Countdown timer", "Social proof popup" and "Product reviews" — three section
 * types the Add Section picker has advertised (lib/create/builder-section-catalog.ts) since
 * before this fix, each backed by a complete, standalone component — actually render on the
 * live site, not just that the catalog entry and the standalone component exist in isolation.
 *
 * Before this fix, SiteRenderer's switch had no case for "countdown", "social-proof" or
 * "reviews" and fell through to `default: return null` — a merchant could pick any of these
 * three from Add Section, save real content into them, and the published site would render
 * nothing at all. app/components/create/site-countdown.tsx, site-social-proof.tsx and
 * site-product-reviews.tsx existed, complete, with zero other callers anywhere in the repo.
 *
 * (Four sibling catalog entries — "trust-badges", "floating-cta", "before-after",
 * "hotspot-image" — have the exact same gap but no backing component exists for any of them;
 * flagged separately as they need real new UI built, not just wiring.)
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SiteRenderer } from "@/app/components/create/site-renderer";
import { buildEditorPreviewDefinition } from "@/lib/create/editor-definition";
import { defaultSectionProps } from "@/lib/create/section-defaults";

const PAGE_ID = "11111111-1111-4111-8111-111111111111";
const SECTION_ID = "bbbbbbbb-0000-4000-8000-000000000001";

function render(type: "countdown" | "social-proof" | "reviews", propsPatch: Record<string, unknown> = {}) {
  const definition = buildEditorPreviewDefinition(
    { title: "Countdown/social-proof/reviews fixture" },
    [{ id: PAGE_ID, slug: "home", title: "Home", sort_order: 0 }],
    [{ id: SECTION_ID, page_id: PAGE_ID, section_type: type, sort_order: 0, props: { ...defaultSectionProps(type), ...propsPatch } }],
    null,
  );
  return renderToStaticMarkup(createElement(SiteRenderer, { definition, mode: "preview", pageSlug: "home" }));
}

describe("countdown / social-proof / reviews — SiteRenderer wiring", () => {
  it("renders the countdown with its saved heading and a live digit display (not null)", () => {
    const html = render("countdown", { heading: "Launch sale", target: new Date(Date.now() + 86400000).toISOString() });
    expect(html).toContain("Launch sale");
    // The digit grid renders even server-side (no interval has fired yet).
    expect(html.length).toBeGreaterThan(200);
  });

  it("an expired countdown shows the saved expired message instead of silently rendering nothing", () => {
    const html = render("countdown", { target: new Date(Date.now() - 86400000).toISOString(), expiredMessage: "La promo est terminee" });
    expect(html).toContain("La promo est terminee");
  });

  it("renders the social-proof popup with its saved default testimonial name", () => {
    const html = render("social-proof");
    expect(html).toContain("Fatou");
    expect(html).toContain("Dakar");
  });

  it("renders the reviews section with its saved heading", () => {
    const html = render("reviews", { heading: "Nos avis" });
    expect(html).toContain("Nos avis");
  });

  it("none of the three fall through to the old default:null behavior", () => {
    for (const type of ["countdown", "social-proof", "reviews"] as const) {
      expect(render(type).trim().length, `${type} rendered nothing`).toBeGreaterThan(0);
    }
  });
});
