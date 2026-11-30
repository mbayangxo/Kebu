/**
 * Regression: the "split" section's schema stores the image at `imageUrl`/`imageAlt`
 * (lib/create/website-schema.ts), but SiteRenderer's "split" case read the legacy `image`
 * key and always rendered `alt=""`. A saved split portrait with `imageUrl` set, and its
 * authored alt text, must actually render — not be silently dropped.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SiteRenderer } from "@/app/components/create/site-renderer";
import { buildEditorPreviewDefinition } from "@/lib/create/editor-definition";

const PAGE_ID = "11111111-1111-4111-8111-111111111111";
const SECTION_ID = "aaaaaaaa-0000-4000-8000-000000000001";

function definition(props: Record<string, unknown>) {
  return buildEditorPreviewDefinition(
    { title: "Split portrait fixture" },
    [{ id: PAGE_ID, slug: "home", title: "Home", sort_order: 0 }],
    [{ id: SECTION_ID, page_id: PAGE_ID, section_type: "split", sort_order: 0, props }],
    null,
  );
}

describe("split section image", () => {
  it("renders the saved portrait and its alt text", () => {
    const html = renderToStaticMarkup(
      createElement(SiteRenderer, {
        definition: definition({
          heading: "Our story",
          body: "",
          imageUrl: "https://example.com/portrait.jpg",
          imageAlt: "Founder at the studio",
        }),
        mode: "preview",
        pageSlug: "home",
      }),
    );
    expect(html).toContain('src="https://example.com/portrait.jpg"');
    expect(html).toContain('alt="Founder at the studio"');
  });

  it("falls back to the legacy `image` key and empty alt when neither is set", () => {
    const html = renderToStaticMarkup(
      createElement(SiteRenderer, {
        definition: definition({ heading: "Our story", body: "", image: "https://example.com/legacy.jpg" }),
        mode: "preview",
        pageSlug: "home",
      }),
    );
    expect(html).toContain('src="https://example.com/legacy.jpg"');
    expect(html).toContain('alt=""');
  });
});
