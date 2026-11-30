/**
 * Proves the three creative section types are actually wired end to end — the schema accepts
 * them, SiteRenderer's switch renders the matching component with the saved props (not just
 * that the standalone components and the schema exist in isolation), and the Inspector's
 * generic "no editor available" fallback no longer covers these three types now that
 * CreativeSectionFields does.
 */
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SiteRenderer } from "@/app/components/create/site-renderer";
import { buildEditorPreviewDefinition } from "@/lib/create/editor-definition";
import { defaultSectionProps } from "@/lib/create/section-defaults";

const PAGE_ID = "11111111-1111-4111-8111-111111111111";
const SECTION_ID = "aaaaaaaa-0000-4000-8000-000000000001";

function render(type: "editorial-cover" | "crt-screen" | "direction-grid", propsPatch: Record<string, unknown> = {}) {
  const definition = buildEditorPreviewDefinition(
    { title: "Creative sections fixture" },
    [{ id: PAGE_ID, slug: "home", title: "Home", sort_order: 0 }],
    [{ id: SECTION_ID, page_id: PAGE_ID, section_type: type, sort_order: 0, props: { ...defaultSectionProps(type), ...propsPatch } }],
    null,
  );
  return renderToStaticMarkup(createElement(SiteRenderer, { definition, mode: "preview", pageSlug: "home" }));
}

describe("creative sections — SiteRenderer wiring", () => {
  it("renders editorial-cover with the saved title and entry link", () => {
    const html = render("editorial-cover", { title: "Mays world", entryLabel: "Enter", entryHref: "/work" });
    expect(html).toContain("Mays world");
    expect(html).toContain("Enter");
    expect(html).toContain('href="/work"');
  });

  it("renders crt-screen with the saved copy", () => {
    const html = render("crt-screen", { title: "Screening room", caption: "Press enter" });
    expect(html).toContain("Screening room");
    expect(html).toContain("Press enter");
  });

  it("renders direction-grid with all four saved links", () => {
    const html = render("direction-grid", {
      links: {
        up: { label: "Studio", href: "/studio" },
        right: { label: "Shop", href: "/shop" },
        down: { label: "Contact", href: "/contact" },
        left: { label: "About", href: "/about" },
      },
    });
    for (const href of ["/studio", "/shop", "/contact", "/about"]) expect(html).toContain(`href="${href}"`);
    for (const label of ["Studio", "Shop", "Contact", "About"]) expect(html).toContain(label);
  });

  it("the Inspector's generic fallback message no longer covers these three types (CreativeSectionFields does)", () => {
    const source = readFileSync("app/create/[id]/page.tsx", "utf8");
    const fallback = source.match(/!\[([^\]]*)\]\.includes\(\s*\n?\s*section\.section_type/);
    expect(fallback, "expected the generic 'no editor available' exclusion list in page.tsx").toBeTruthy();
    for (const type of ["editorial-cover", "crt-screen", "direction-grid"]) {
      expect(fallback![1]).toContain(`"${type}"`);
    }
  });
});
