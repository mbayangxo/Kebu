/**
 * Proves two substantial, fully-built features are actually reachable from the Shop admin UI,
 * not just that their components/APIs exist in isolation:
 *
 * - `ShopNewsletterPanel` (app/components/shop/shop-newsletter-panel.tsx, 217 lines) reads
 *   `GET /api/projects/[id]/newsletter` — real, working, but had zero mount point anywhere in
 *   the app, so a merchant could never see who signed up through their site's own "Email list"
 *   section.
 * - `EmailFlowsPanel` (app/components/create/email-flows-panel.tsx, 759 lines) is a complete
 *   Klaviyo-style automation UI (subscribe / order_placed / cart_abandoned triggers, multi-step
 *   sequences) backed by a full CRUD API (app/api/projects/[id]/flows/**), an enrollment/send
 *   engine (lib/email/automation-flows.ts) and an already-scheduled cron
 *   (/api/cron/process-email-flows in vercel.json) — but, like the newsletter panel, had no
 *   mount point, so none of that backend was reachable by an actual merchant.
 *
 * Both are now wired into app/shop/[projectId]/shop-admin-client.tsx under "newsletter"/"flows"
 * tabs, with real left-nav entries in app/components/shop/shop-side-nav.tsx. This test guards
 * both ends of that wiring (nav entry + tab recognized + tab renders the real panel) so the
 * routing can't silently regress back to unreachable.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NAV_GROUPS } from "@/app/components/shop/shop-side-nav";

describe("Shop admin — newsletter and email-flows panels are reachable", () => {
  it("the left nav links to both features", () => {
    const allItems = NAV_GROUPS.flatMap((g) => g.items);
    expect(allItems.some((i) => i.tab === "newsletter")).toBe(true);
    expect(allItems.some((i) => i.tab === "flows")).toBe(true);
  });

  it("shop-admin-client.tsx recognizes both tabs and renders the real panels for them", () => {
    const source = readFileSync("app/shop/[projectId]/shop-admin-client.tsx", "utf8");

    const validTabs = source.match(/const VALID_TABS = new Set\(\[([^\]]*)\]\)/);
    expect(validTabs, "expected a VALID_TABS set in shop-admin-client.tsx").toBeTruthy();
    expect(validTabs![1]).toContain('"newsletter"');
    expect(validTabs![1]).toContain('"flows"');

    expect(source).toMatch(/import\s*\{\s*ShopNewsletterPanel\s*\}\s*from\s*"@\/app\/components\/shop\/shop-newsletter-panel"/);
    expect(source).toMatch(/import\s*\{\s*EmailFlowsPanel\s*\}\s*from\s*"@\/app\/components\/create\/email-flows-panel"/);

    expect(source).toMatch(/tab === "newsletter" && <ShopNewsletterPanel\b/);
    expect(source).toMatch(/tab === "flows" && <EmailFlowsPanel\b/);
  });
});
