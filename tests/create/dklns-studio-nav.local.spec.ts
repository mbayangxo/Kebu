/**
 * Real-browser verification that /dklns-studio's header now carries a real
 * site nav (read from ownerSiteNav's fallback — the real DKLNS_NAV template,
 * since no live Supabase project exists in this sandbox) instead of the old
 * hardcoded "DKLNS" title with a single static "May Lècor ↗" link and no way
 * to the rest of the real agency site — the same gap NDAOAN House's own
 * landing page had, found and fixed the same way.
 */
import { test, expect } from "playwright/test";
import { DKLNS_NAV } from "@/lib/create/dklns-site";

test.describe("DKLNS — real site nav on the campaign-board landing page", () => {
  test("every real agency page link is on screen and points at the real route", async ({ page }) => {
    await page.goto("/dklns-studio", { waitUntil: "load" });
    await expect(page.getByRole("heading", { name: "DKLNS" })).toBeVisible();
    for (const link of DKLNS_NAV) {
      await expect(page.getByRole("link", { name: link.label, exact: true })).toHaveAttribute("href", link.href);
    }
    // The original static May Lècor link is preserved alongside the real nav.
    await expect(page.getByRole("link", { name: "May Lècor ↗" })).toHaveAttribute("href", "https://www.maylecor.com/");
  });

  test("the real campaign board renders with the real campaign-wall frames", async ({ page }) => {
    await page.goto("/dklns-studio", { waitUntil: "load" });
    await expect(page.locator(".cb-world, [class*='cb-']").first()).toBeAttached();
  });
});
