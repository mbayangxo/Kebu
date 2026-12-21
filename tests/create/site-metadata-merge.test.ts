/**
 * Regression guard for a real bug: Next.js metadata merging is shallow per key — a
 * segment that sets `openGraph`/`twitter` entirely REPLACES the parent layout's,
 * never deep-merges it (confirmed in this exact Next.js version's own docs,
 * node_modules/next/dist/docs/01-app/03-api-reference/04-functions/generate-metadata.md,
 * "Merging" → "Overwriting fields"). app/sites/[subdomain]/page.tsx (the home page of
 * every published Kebu site) used to export its own `generateMetadata` with a bare
 * { title, description, openGraph: {title,description,type}, twitter: {card,title,description} }
 * — which silently dropped the layout's richer openGraph.images/url/siteName/locale
 * and twitter.creator/site/images for the single most-shared page of every site. Fixed
 * by removing the page-level override and relying on layout.tsx's complete metadata
 * (lib/create/site-seo.ts's siteMetadataFromDefinition), same as every other page of a
 * published site (app/sites/[subdomain]/[pageSlug]/page.tsx) already does.
 */
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ loadDeployment: vi.fn() }));
vi.mock("@/lib/create/public-site-loader", () => ({ loadPublicDeployment: mocks.loadDeployment }));

const baseDeployment = {
  projectId: "p1",
  subdomain: "baobab",
  publicPath: "/sites/baobab",
  publishedAt: "2026-12-01T00:00:00Z",
  definition: { schemaVersion: "website-v1", title: "Baobab Studio", theme: {}, pages: [{ slug: "home", title: "Home", sections: [] }] },
  seo: {
    metaTitle: "Baobab Studio",
    metaDescription: "Handwoven baskets from Dakar.",
    faviconUrl: "",
    ogImageUrl: "https://cdn.example/og.jpg",
    ogTitle: "",
    keywords: "",
    noIndex: false,
    focusKeyword: "",
    siteName: "",
    locale: "en",
    twitterHandle: "baobabstudio",
    googleSiteVerification: "",
    businessType: "Store" as const,
    businessName: "",
    city: "",
    country: "",
    sameAs: "",
  },
  httpsUrl: "https://baobab.kebu.africa",
  customDomainUrl: null,
};

describe("app/sites/[subdomain]/page.tsx no longer overrides openGraph/twitter", () => {
  it("has no generateMetadata export of its own — the layout's complete metadata applies unmodified", async () => {
    const pageModule = await import("@/app/sites/[subdomain]/page");
    expect(pageModule).not.toHaveProperty("generateMetadata");
  });

  it("the layout it now fully relies on produces a complete openGraph/twitter (the fields the old page-level override used to drop)", async () => {
    mocks.loadDeployment.mockResolvedValue(baseDeployment);
    const layoutModule = await import("@/app/sites/[subdomain]/layout");
    const meta = await layoutModule.generateMetadata({ params: Promise.resolve({ subdomain: "baobab" }) });
    expect(meta.openGraph?.images).toEqual([{ url: "https://cdn.example/og.jpg", width: 1200, height: 630, alt: "Baobab Studio" }]);
    expect(meta.openGraph).toMatchObject({ url: "https://baobab.kebu.africa", siteName: "Baobab Studio", locale: "en" });
    expect(meta.twitter).toMatchObject({ card: "summary_large_image", creator: "@baobabstudio", site: "@baobabstudio" });
  });
});

describe("app/sites/[subdomain]/blog/[slug]/page.tsx sets its own complete post metadata", () => {
  it("unfurls with the post's own title/excerpt/cover, not the site's generic preview", async () => {
    vi.resetModules();
    const project = { id: "proj1", title: "Baobab Studio" };
    const post = { title: "Our weaving process", excerpt: "How every basket is made by hand.", cover_url: "https://cdn.example/weaving.jpg" };
    const chain = (result: unknown) => ({ select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: result, error: null }) });
    const from = vi.fn((table: string) => (table === "projects" ? chain(project) : chain(post)));
    vi.doMock("@/lib/opportunity/admin", () => ({ createServiceClient: () => ({ from }) }));

    const blogModule = await import("@/app/sites/[subdomain]/blog/[slug]/page");
    const meta = await blogModule.generateMetadata({ params: Promise.resolve({ subdomain: "baobab", slug: "weaving" }) });

    expect(meta.title).toBe("Our weaving process · Baobab Studio");
    expect(meta.openGraph).toMatchObject({ type: "article", title: "Our weaving process · Baobab Studio" });
    expect(meta.openGraph?.images).toEqual([{ url: "https://cdn.example/weaving.jpg", alt: "Our weaving process · Baobab Studio" }]);
    expect(meta.twitter).toMatchObject({ card: "summary_large_image", images: ["https://cdn.example/weaving.jpg"] });
    vi.doUnmock("@/lib/opportunity/admin");
  });

  it("falls back to a plain summary card (no images key) when the post has no cover", async () => {
    vi.resetModules();
    const project = { id: "proj1", title: "Baobab Studio" };
    const post = { title: "A note from the founder", excerpt: "Thank you for a wonderful year.", cover_url: null };
    const chain = (result: unknown) => ({ select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue({ data: result, error: null }) });
    const from = vi.fn((table: string) => (table === "projects" ? chain(project) : chain(post)));
    vi.doMock("@/lib/opportunity/admin", () => ({ createServiceClient: () => ({ from }) }));

    const blogModule = await import("@/app/sites/[subdomain]/blog/[slug]/page");
    const meta = await blogModule.generateMetadata({ params: Promise.resolve({ subdomain: "baobab", slug: "note" }) });

    expect(meta.twitter).toMatchObject({ card: "summary" });
    expect(meta.openGraph).not.toHaveProperty("images");
    expect(meta.twitter).not.toHaveProperty("images");
    vi.doUnmock("@/lib/opportunity/admin");
  });
});
