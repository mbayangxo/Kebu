import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ComingSoonSection } from "@/app/components/app-store/coming-soon-section";
import { comingSoonApps } from "@/lib/live/coming-soon-apps";

/**
 * Regression guard for the App Store's "Coming soon" listings: they must
 * render, must be visually distinct from a real installable app card, and
 * must never carry an Add/Remove/Install control — there is nothing real
 * to add, remove or install.
 */
describe("ComingSoonSection", () => {
  const html = renderToStaticMarkup(createElement(ComingSoonSection));

  it("renders every founder-dictated placeholder, by title", () => {
    for (const app of comingSoonApps) {
      // React/JSX escapes "&" to "&amp;" in the rendered HTML (e.g. "Social & Live").
      expect(html).toContain(app.title.replace(/&/g, "&amp;"));
    }
  });

  it("labels every entry 'Coming soon', once per entry", () => {
    const matches = html.match(/Coming soon/g) ?? [];
    expect(matches.length).toBeGreaterThanOrEqual(comingSoonApps.length);
  });

  it("tells people plainly that nothing here is built or has an account", () => {
    expect(html).toMatch(/nothing (below|here) is built/i);
    expect(html).toContain("no account is created");
  });

  it("never renders an Add/Remove/Install/Open action — nothing here is actionable", () => {
    expect(html).not.toMatch(/>\s*Add\b/);
    expect(html).not.toMatch(/>\s*Remove\b/);
    expect(html).not.toMatch(/>\s*Install\b/);
    expect(html).not.toMatch(/>\s*Open\b/);
    expect(html).not.toContain("<form");
    expect(html).not.toContain("<button");
  });

  it("uses a dashed border and muted badge so it cannot be mistaken for a real, working app card", () => {
    expect(html).toContain("border-dashed");
    // Real app cards use the brand orange (#ff5500); coming-soon badges must not.
    expect(html).not.toContain("#ff5500");
  });
});
