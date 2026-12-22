import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { SiteRenderer } from "@/app/components/create/site-renderer";
import { mayjorGoodWebsiteDefinition } from "@/lib/create/mayjor-good-site";
import { validateWebsiteDefinition } from "@/lib/create/website-schema";

const def = mayjorGoodWebsiteDefinition();
const published = validateWebsiteDefinition(def);
if (!published.ok) throw new Error(published.error);
const render = (pageSlug: string) => renderToStaticMarkup(createElement(SiteRenderer, { definition: published.data, mode: "live", pageSlug, siteBase: "" }));

describe("For The Mayjor Good: standalone site per owner direction", () => {
  test("is its own multi-page site, not a page of May's site", () => {
    expect(def.title).toBe("For The Mayjor Good");
    expect(def.pages.length).toBeGreaterThanOrEqual(8);
    expect(JSON.stringify(def)).not.toMatch(/maylecor\.com|musician-maylecor/);
    expect(def.theme.experience).toBe("hybrid");
  });

  test("carries information and member updates, with no donation or giving flow", () => {
    const blob = JSON.stringify(def).toLowerCase();
    expect(def.pages.some((p) => p.slug === "give")).toBe(false);
    expect(blob).not.toMatch(/donat|\/give\b|"give"|giving|your gift|support the work/);
    const updates = def.pages.find((p) => p.slug === "updates");
    expect(updates?.sections.some((s) => s.type === "newsletter")).toBe(true);
    expect(def.pages.every((p) => p.sections.every((s) => s.type !== "joko" && s.type !== "products"))).toBe(true);
  });

  test("ships no invented contact details or owner-facing sample copy", () => {
    const blob = JSON.stringify(def);
    expect(blob).not.toMatch(/\+221 ?77 ?000|\+221770000000|hello@forthemayjorgood\.org/);
    expect(blob).not.toMatch(/Replace with|sample — swap|swap for real|lorem/i);
    const contact = def.pages.find((p) => p.slug === "contact")!;
    expect(contact.sections.some((s) => s.type === "form")).toBe(true);
    expect(contact.sections.some((s) => s.type === "whatsapp" || s.type === "contact")).toBe(false);
  });

  test("every internal link points at a page that exists", () => {
    const slugs = new Set(def.pages.map((p) => `/${p.slug === "home" ? "" : p.slug}`));
    const links = [...JSON.stringify(def).matchAll(/"(?:href|buttonHref|url)":"(\/[a-z-]*)"/g)].map((m) => m[1]);
    expect(links.length).toBeGreaterThan(10);
    for (const href of links) if (!href.startsWith("/templates/")) expect(slugs, href).toContain(href);
  });

  test("home opens with a scroll-driven scene using May's own cutout and editorial chapters", () => {
    const home = def.pages.find((p) => p.slug === "home")!;
    const scene = home.sections.find((s) => s.id === "mayjor-home-scene")!;
    expect(scene.props).toMatchObject({ layout: "immersive", sceneMode: "timeline" });
    const html = render("home");
    expect(html).toContain('class="kscene"');
    expect(html).toContain('src="/templates/maylecor/may-figure.png"');
    expect(html).toContain('href="/mission"');
    // Editorial chapters are interactive visual chapters with original illustrations.
    expect(html).toContain('class="vch"');
    expect(html).toContain('aria-label="Illustration: Art"');
    expect(html).toContain("Member updates");
  });

  test("every page renders on the live path without errors", () => {
    for (const page of def.pages) expect(render(page.slug).length, page.slug).toBeGreaterThan(500);
  });
});

test("a saved form section without fields renders the default fields instead of crashing the page", async () => {
  const { SiteFormSection } = await import("@/app/components/create/site-form-section");
  const html = renderToStaticMarkup(createElement(SiteFormSection, { sectionId: "f", props: { heading: "Write to us" } as never }));
  expect(html).toContain("Your name");
  expect(html).toContain("textarea");
});

describe("For The Mayjor Good: visual chapters on inner pages", () => {
  test("Service and Opportunity tell their programmes as illustrated chapters with the same honest words", () => {
    const service = render("service");
    expect(service).toContain('class="vch"');
    for (const t of ["School supplies", "SST &amp; talibés", "Food &amp; shower", "Medical &amp; clinics", "Monthly groceries", "Orphans"]) expect(service).toContain(`<h3>${t}</h3>`);
    expect(service).toContain('aria-label="Illustration: Medical &amp; clinics"');
    const opp = render("opportunity");
    expect(opp).toContain("<h3>Youth jobs</h3>");
    expect(opp).not.toContain("<img class=\"vch-photo\""); // illustrations only; no invented programme photography
  });
});
