import { describe, expect, it } from "vitest";
import { checkMarketplaceReadiness } from "@/lib/create/marketplace-ready-checker";
import { validateWebsiteDefinition, type WebsiteDefinition } from "@/lib/create/website-schema";

function define(input: unknown): WebsiteDefinition {
  const result = validateWebsiteDefinition(input);
  if (!result.ok) throw new Error(`Fixture does not validate: ${result.error}`);
  return result.data;
}

/**
 * The checker is a defensive, structural walk — it does not re-run zod itself — so it must
 * also hold up against a definition that didn't come through today's save-time validation
 * (an older snapshot, a direct migration write). This bypasses `validateWebsiteDefinition` on
 * purpose for cases like an inline data: URI, which the current per-field schema length caps
 * would already reject at save time.
 */
function unvalidated(input: unknown): WebsiteDefinition {
  return input as WebsiteDefinition;
}

function baseSite(pages: unknown[]): Record<string, unknown> {
  return {
    schemaVersion: "website-v1",
    title: "Checker fixture",
    theme: {},
    seo: {
      metaTitle: "A real business",
      metaDescription: "A description that is long enough to be useful for search results and social sharing previews.",
      ogImageUrl: "https://example.com/og.png",
      faviconUrl: "https://example.com/favicon.png",
    },
    pages,
  };
}

function page(slug: string, sections: unknown[], deviceLayouts?: unknown) {
  return { slug, title: slug, sections, ...(deviceLayouts ? { deviceLayouts } : {}) };
}

describe("checkMarketplaceReadiness", () => {
  it("reports ready with a score of 100 for a clean site", () => {
    const def = define(
      baseSite([
        page("home", [
          { id: "hero", type: "hero", props: { heading: "Welcome", buttonHref: "/contact" } },
          { id: "contact", type: "contact", props: {} },
        ]),
        page("contact", [{ id: "c1", type: "contact", props: {} }]),
      ]),
    );
    const report = checkMarketplaceReadiness(def);
    expect(report.ready).toBe(true);
    expect(report.score).toBe(100);
    expect(report.totals).toEqual({ blockers: 0, warnings: 0 });
  });

  it("flags an internal link to a page that doesn't exist as a blocker", () => {
    const def = define(
      baseSite([page("home", [{ id: "hero", type: "hero", props: { heading: "Hi", buttonHref: "/pricing" } }])]),
    );
    const report = checkMarketplaceReadiness(def);
    expect(report.ready).toBe(false);
    const issue = report.issues.find((i) => i.category === "links");
    expect(issue?.severity).toBe("blocker");
    expect(issue?.message).toContain("/pricing");
    expect(issue?.aiFixable).toBe(true);
  });

  it("does not flag known system routes or real page slugs", () => {
    const def = define(
      baseSite([
        page("home", [{ id: "hero", type: "hero", props: { heading: "Hi", buttonHref: "/cart" } }]),
        page("about", [{ id: "a", type: "text", props: { heading: "About", body: "hi" } }]),
      ]),
    );
    const report = checkMarketplaceReadiness(def);
    expect(report.issues.filter((i) => i.category === "links")).toHaveLength(0);
  });

  it("flags a gallery item with no image as a blocker, and warns on missing alt text separately", () => {
    const def = define(
      baseSite([
        page("home", [
          {
            id: "g1",
            type: "gallery",
            props: { items: [{ src: "", alt: "" }, { src: "https://example.com/a.jpg", alt: "" }] },
          },
        ]),
      ]),
    );
    const report = checkMarketplaceReadiness(def);
    const missingImage = report.issues.find((i) => i.category === "media" && i.message.includes("no image"));
    const missingAlt = report.issues.find((i) => i.category === "accessibility" && i.message.includes("alt text"));
    expect(missingImage?.severity).toBe("blocker");
    // Only the item that actually has an image (and no alt) should get the accessibility warning.
    expect(missingAlt?.severity).toBe("warning");
    expect(missingAlt?.message).toContain("Image 2");
  });

  it("does not warn about alt text on an empty gallery item (already covered by the missing-image blocker)", () => {
    const def = define(
      baseSite([page("home", [{ id: "g1", type: "gallery", props: { items: [{ src: "", alt: "" }] } }])]),
    );
    const report = checkMarketplaceReadiness(def);
    expect(report.issues.filter((i) => i.category === "accessibility")).toHaveLength(0);
  });

  it("flags a dangling id in a page's responsive device layout as a blocker", () => {
    const def = define(
      baseSite([
        page(
          "home",
          [{ id: "hero", type: "hero", props: { heading: "Hi" } }],
          { tablet: { hiddenSections: ["hero"] }, mobile: { sectionOrder: ["hero", "ghost-section"] } },
        ),
      ]),
    );
    const report = checkMarketplaceReadiness(def);
    const issue = report.issues.find((i) => i.category === "responsive");
    expect(issue?.severity).toBe("blocker");
    expect(issue?.message).toContain("ghost-section");
  });

  it("flags more than one main landmark on the same page", () => {
    const def = define(
      baseSite([
        page("home", [
          { id: "a", type: "text", props: { body: "a" }, a11y: { landmark: "main" } },
          { id: "b", type: "text", props: { body: "b" }, a11y: { landmark: "main" } },
        ]),
      ]),
    );
    const report = checkMarketplaceReadiness(def);
    expect(report.issues.some((i) => i.category === "accessibility" && i.message.includes("2 sections"))).toBe(true);
  });

  it("flags missing SEO metadata", () => {
    const def = define({
      schemaVersion: "website-v1",
      title: "No SEO",
      theme: {},
      pages: [page("home", [{ id: "a", type: "text", props: { body: "hi" } }])],
    });
    const report = checkMarketplaceReadiness(def);
    expect(report.issues.find((i) => i.id === "seo:site:missing")?.severity).toBe("warning");
  });

  it("flags an empty SEO title as a blocker and a long description as a warning", () => {
    const def = define({
      ...baseSite([page("home", [{ id: "a", type: "text", props: { body: "hi" } }])]),
      seo: { metaTitle: "", metaDescription: "x".repeat(200) },
    });
    const report = checkMarketplaceReadiness(def);
    expect(report.issues.find((i) => i.id === "seo:site:metaTitle")?.severity).toBe("blocker");
    expect(report.issues.find((i) => i.id === "seo:site:metaDescriptionLong")?.severity).toBe("warning");
  });

  it("flags an http:// link as an insecure warning, not a broken-link blocker", () => {
    const def = define(
      baseSite([page("home", [{ id: "hero", type: "hero", props: { heading: "Hi", buttonHref: "http://insecure.example.com" } }])]),
    );
    const report = checkMarketplaceReadiness(def);
    expect(report.issues.filter((i) => i.category === "links")).toHaveLength(0);
    const issue = report.issues.find((i) => i.category === "security" && i.message.includes("insecure"));
    expect(issue?.severity).toBe("warning");
    expect(issue?.aiFixable).toBe(false);
  });

  it("does not flag a safe https:// external link or a mailto:/tel: link", () => {
    const def = define(
      baseSite([
        page("home", [
          {
            id: "hero",
            type: "hero",
            props: { heading: "Hi", buttonHref: "https://example.com/book", secondaryButtonHref: "mailto:hi@example.com" },
          },
        ]),
      ]),
    );
    const report = checkMarketplaceReadiness(def);
    expect(report.issues.filter((i) => i.category === "links" || i.category === "security")).toHaveLength(0);
  });

  it("flags a leaked-looking secret in page content as a security blocker", () => {
    const def = define(
      baseSite([
        page("home", [
          { id: "a", type: "text", props: { heading: "Notes", body: "Our key is sk-abcdEFGH1234567890ijklmnop, keep it safe." } },
        ]),
      ]),
    );
    const report = checkMarketplaceReadiness(def);
    const issue = report.issues.find((i) => i.category === "security" && i.severity === "blocker");
    expect(issue).toBeDefined();
    expect(issue?.aiFixable).toBe(false);
  });

  it("flags a large inline data: URI as a performance blocker", () => {
    const bigDataUri = `data:image/png;base64,${"A".repeat(250_000)}`;
    const def = unvalidated(
      baseSite([page("home", [{ id: "a", type: "image", props: { src: bigDataUri, alt: "Logo" } }])]),
    );
    const report = checkMarketplaceReadiness(def);
    const issue = report.issues.find((i) => i.category === "performance" && i.message.includes("embeds a large asset"));
    expect(issue?.severity).toBe("blocker");
  });

  it("flags an oversized gallery as a performance warning", () => {
    const items = Array.from({ length: 60 }, (_, i) => ({ src: `https://example.com/${i}.jpg`, alt: `Photo ${i}` }));
    const def = define(baseSite([page("home", [{ id: "g1", type: "gallery", props: { items } }])]));
    const report = checkMarketplaceReadiness(def);
    const issue = report.issues.find((i) => i.category === "performance" && i.message.includes("60 items"));
    expect(issue?.severity).toBe("warning");
  });

  it("computes a lower score as blockers and warnings accumulate, never below 0", () => {
    const sections = Array.from({ length: 20 }, (_, i) => ({
      id: `s${i}`,
      type: "hero" as const,
      props: { heading: `Section ${i}`, buttonHref: "/missing-page" },
    }));
    const def = define(baseSite([page("home", sections)]));
    const report = checkMarketplaceReadiness(def);
    expect(report.totals.blockers).toBe(20);
    expect(report.score).toBe(0);
    expect(report.ready).toBe(false);
  });

  it("never mutates the input definition", () => {
    const def = define(
      baseSite([page("home", [{ id: "hero", type: "hero", props: { heading: "Hi", buttonHref: "/missing" } }])]),
    );
    const before = JSON.stringify(def);
    checkMarketplaceReadiness(def);
    expect(JSON.stringify(def)).toBe(before);
  });

  it("flags a plain image section with a photo but no alt text", () => {
    const def = define(baseSite([page("home", [{ id: "a", type: "image", props: { src: "https://example.com/a.jpg", alt: "" } }])]));
    const report = checkMarketplaceReadiness(def);
    const issue = report.issues.find((i) => i.category === "accessibility");
    expect(issue?.severity).toBe("warning");
    expect(issue?.message).toContain("no alt text");
  });

  it("does not flag a plain image section that has alt text", () => {
    const def = define(baseSite([page("home", [{ id: "a", type: "image", props: { src: "https://example.com/a.jpg", alt: "A woven basket" } }])]));
    const report = checkMarketplaceReadiness(def);
    expect(report.issues.filter((i) => i.category === "accessibility")).toHaveLength(0);
  });

  it("flags a 3D camera move or object motion set on a gallery item with no model as a broken-animation blocker", () => {
    const def = define(
      baseSite([page("home", [{ id: "g1", type: "gallery", props: { items: [{ src: "https://example.com/a.jpg", alt: "A stall", camera: "orbit" }] } }])]),
    );
    const report = checkMarketplaceReadiness(def);
    const issue = report.issues.find((i) => i.category === "animation" && i.message.includes("camera move"));
    expect(issue?.severity).toBe("blocker");
    expect(issue?.aiFixable).toBe(true);
  });

  it("does not flag a camera move when a 3D model is actually attached", () => {
    const def = define(
      baseSite([page("home", [{
        id: "g1", type: "gallery",
        props: { items: [{ src: "https://example.com/a.jpg", alt: "A stall", camera: "orbit", modelUrl: "https://example.com/stall.glb" }] },
      }])]),
    );
    const report = checkMarketplaceReadiness(def);
    expect(report.issues.filter((i) => i.category === "animation")).toHaveLength(0);
  });

  it("flags a video trim set on a gallery item with no video as a warning", () => {
    const def = define(
      baseSite([page("home", [{ id: "g1", type: "gallery", props: { items: [{ src: "https://example.com/a.jpg", alt: "A stall", clipIn: 10, clipOut: 80 }] } }])]),
    );
    const report = checkMarketplaceReadiness(def);
    const issue = report.issues.find((i) => i.category === "animation" && i.message.includes("video trim"));
    expect(issue?.severity).toBe("warning");
  });

  it("does not flag a video trim when a video is actually attached", () => {
    const def = define(
      baseSite([page("home", [{
        id: "g1", type: "gallery",
        props: { items: [{ src: "https://example.com/a.jpg", alt: "A stall", clipIn: 10, clipOut: 80, videoSrc: "https://example.com/stall.mp4" }] },
      }])]),
    );
    const report = checkMarketplaceReadiness(def);
    expect(report.issues.filter((i) => i.category === "animation")).toHaveLength(0);
  });
});
