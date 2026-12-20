import { describe, expect, test, vi } from "vitest";
import { demoTemplateForViewer } from "@/lib/create/demo-template-access";
import { TEMPLATE_SEEDS, publicTemplateSeeds } from "@/lib/create/templates-seed";
import { FOUNDER_PORTFOLIO_OWNER_EMAILS } from "@/lib/create/portfolio-owner";

const owner = FOUNDER_PORTFOLIO_OWNER_EMAILS[0];
const privateSlugs = TEMPLATE_SEEDS.filter((t) => t.visibility === "owner_portfolio").map((t) => t.slug);

describe("owner-only demo templates", () => {
  test("covers the flagship and reference demos", () => {
    expect(privateSlugs).toEqual(expect.arrayContaining(["musician-maylecor-ksendr", "foundation-mayjor-good", "showcase-legally-blonde"]));
  });
  test("other signed-in users and signed-out viewers get nothing for owner templates", () => {
    for (const slug of privateSlugs) {
      expect(demoTemplateForViewer(slug, "someone@example.com"), slug).toBeNull();
      expect(demoTemplateForViewer(slug, null), slug).toBeNull();
      expect(demoTemplateForViewer(slug, ` ${owner.toUpperCase()} `)?.slug, slug).toBe(slug);
    }
  });
  test("public templates stay open, unknown slugs stay not found", () => {
    const pub = publicTemplateSeeds()[0]!;
    expect(demoTemplateForViewer(pub.slug, "someone@example.com")?.slug).toBe(pub.slug);
    expect(demoTemplateForViewer("no-such-template", owner)).toBeNull();
  });
});

describe("demo page enforces it server-side", () => {
  test("renders notFound for a non-owner and the template for the owner", async () => {
    let email: string | null = "someone@example.com";
    vi.doMock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: email ? { email } : null } }) } }) }));
    vi.doMock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); }, redirect: (u: string) => { throw new Error(`REDIRECT ${u}`); } }));
    const { default: Page } = await import("@/app/create/demo/[slug]/[[...path]]/page");
    const params = Promise.resolve({ slug: "showcase-legally-blonde" });
    await expect(Page({ params })).rejects.toThrow("NEXT_NOT_FOUND");
    email = null;
    await expect(Page({ params: Promise.resolve({ slug: "foundation-mayjor-good" }) })).rejects.toThrow("NEXT_NOT_FOUND");
    email = owner;
    const element = await Page({ params: Promise.resolve({ slug: "foundation-mayjor-good" }) });
    expect((element as { props: { slug: string } }).props.slug).toBe("foundation-mayjor-good");
    vi.doUnmock("@/lib/supabase/server");
    vi.doUnmock("next/navigation");
  });
});
