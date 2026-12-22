import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import AfricanMagazinesAdminPage from "@/app/admin/magazines/page";

/**
 * African Magazines is the founder's fourth future idea — explicitly an
 * internal Kebu HQ/admin placeholder ("within Kabu admin ... HQ
 * headquarters admin"), not a public feature. This page is reached only
 * through the `/admin/*` middleware session gate (see middleware.ts /
 * ADMIN_SESSION_COOKIE), the same one every other Kebu Record page uses,
 * so this test only needs to cover the page's own honesty, not auth.
 */
describe("app/admin/magazines (African Magazines HQ placeholder)", () => {
  const html = renderToStaticMarkup(createElement(AfricanMagazinesAdminPage));

  it("names the feature and marks it internal, team-only and coming soon", () => {
    expect(html).toContain("African Magazines");
    expect(html).toContain("Internal");
    expect(html).toContain("Team only");
    expect(html).toContain("Coming soon");
  });

  it("plainly says it is a placeholder with nothing built", () => {
    expect(html.toLowerCase()).toMatch(/placeholder/);
    expect(html.toLowerCase()).toMatch(/not built|none of it is built/);
  });

  it("explicitly disclaims editorial accounts, content and a publishing pipeline", () => {
    const lower = html.toLowerCase();
    expect(lower).toMatch(/no magazine (content|issues)/);
    expect(lower).toMatch(/no (editorial accounts|publishing)/);
  });

  it("never renders an action to create, publish or sign up for anything", () => {
    expect(html).not.toContain("<form");
    expect(html).not.toContain("<button");
    expect(html).not.toMatch(/>\s*(Publish|Create|Sign up|Add)\b/);
  });

  it("links back to Kebu Record", () => {
    expect(html).toContain('href="/admin/record"');
  });
});
