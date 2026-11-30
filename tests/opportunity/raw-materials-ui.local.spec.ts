import { test, expect } from "playwright/test";

/**
 * Real browser, real `next dev`, the Opportunity OS Raw Materials page as a
 * logged-out visitor would see it — no Supabase/DB involved (the page is
 * pure static dataset content). Run via scripts/verify-raw-materials-local-ui.mjs.
 */
test.describe("Opportunity OS — Raw materials & business ideas", () => {
  test("reachable from the Opportunity OS tab bar, and is a real link a user can find", async ({ page }) => {
    await page.goto("/opportunity/raw-materials");
    // The tab bar itself links to this page — confirms it's wired into real navigation, not a hidden route.
    const tab = page.getByRole("link", { name: "Raw materials" });
    await expect(tab).toBeVisible();
    await expect(tab).toHaveAttribute("href", "/opportunity/raw-materials");
    await expect(page.getByRole("heading", { name: /What's actually here/i })).toBeVisible();
  });

  test("defaults to Senegal with real country-specific content", async ({ page }) => {
    await page.goto("/opportunity/raw-materials");
    await expect(page.getByTestId("raw-materials-country-bundle")).toContainText("Lac Rose");
    await expect(page.getByTestId("raw-materials-country-bundle")).toContainText("Casamance");
  });

  test("switching the country chip actually changes the rendered content", async ({ page }) => {
    await page.goto("/opportunity/raw-materials");
    await expect(page.getByTestId("raw-materials-country-bundle")).toContainText("Lac Rose");

    await page.getByTestId("country-chip-Ghana").click();
    await expect(page.getByTestId("raw-materials-country-bundle")).not.toContainText("Lac Rose");
    await expect(page.getByTestId("raw-materials-country-bundle")).toContainText(/cocoa/i);
  });

  test("a country with no deep profile shows honest coverage, not fabricated content", async ({ page }) => {
    await page.goto("/opportunity/raw-materials");
    await page.getByTestId("country-chip-Morocco").click();
    await expect(page.getByTestId("raw-materials-country-bundle")).toContainText(
      /don.t have a full country deep-profile/i,
    );
    // Morocco still has real trade-gap data — not an empty page.
    await expect(page.getByTestId("raw-materials-country-bundle")).toContainText(/argan/i);
  });

  test("search narrows to real results across countries and jumps to the matching country on click", async ({
    page,
  }) => {
    await page.goto("/opportunity/raw-materials");
    await page.getByTestId("raw-materials-search").fill("cocoa");
    const results = page.getByTestId("raw-materials-search-results");
    await expect(results).toContainText(/match/i);
    await expect(results).toContainText(/cocoa/i);

    await results.getByRole("button").first().click();
    // Clicking a result clears the search and lands back on the country bundle view.
    await expect(page.getByTestId("raw-materials-search")).toHaveValue("");
    await expect(page.getByTestId("raw-materials-country-bundle")).toBeVisible();
  });

  test("a nonsense search is honest about finding nothing real, not inventing a result", async ({ page }) => {
    await page.goto("/opportunity/raw-materials");
    await page.getByTestId("raw-materials-search").fill("zzzznonexistentqueryxyz123");
    await expect(page.getByTestId("raw-materials-search-results")).toContainText(/no match in the real dataset/i);
  });
});
