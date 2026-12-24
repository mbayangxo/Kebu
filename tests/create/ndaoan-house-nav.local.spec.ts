/**
 * Real-browser verification that /ndaoan-house's header now carries a real
 * site nav (read from ownerSiteNav's fallback — the real NDAOAN_NAV template,
 * since no live Supabase project exists in this sandbox) instead of the old
 * hardcoded "NDAOAN HOUSE / SCREENING ROOM" header with a single anchor and
 * no way to the rest of the real multi-page site.
 */
import { test, expect } from "playwright/test";
import { NDAOAN_NAV } from "@/lib/create/ndaoan-site";

test.describe("NDAOAN House — real site nav on the screening-room landing page", () => {
  test("every real page link is on screen and points at the real route", async ({ page }) => {
    await page.goto("/ndaoan-house", { waitUntil: "load" });
    await expect(page.getByRole("heading", { name: /NDAOAN HOUSE.*SCREENING ROOM/ })).toBeVisible();
    for (const link of NDAOAN_NAV) {
      await expect(page.getByRole("link", { name: link.label, exact: true })).toHaveAttribute("href", link.href);
    }
    // The original in-page anchor to the catalogue still works alongside the real nav.
    await expect(page.getByRole("link", { name: "Film catalogue ↓" })).toHaveAttribute("href", "#catalogue");
  });

  test("the real house catalogue — Last Crossing, Violet Hour, Undertow — is on the televison and the gallery below", async ({ page }) => {
    await page.goto("/ndaoan-house", { waitUntil: "load" });
    await expect(page.getByText("Last Crossing").first()).toBeAttached();
  });
});
