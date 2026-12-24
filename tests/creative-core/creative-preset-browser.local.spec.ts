/**
 * Real-browser verification of the reusable creative-preset mechanism (item 12): captures the
 * dev-only QA fixture's source element's real motion+parallax, then applies it to a different,
 * initially-bare target element through the exact same `setMotion`/`setParallax` ops a manual
 * inspector edit would use. Network-free on purpose — the saved-presets library
 * (app/api/create/presets, supabase/migrations/20261224010000_creative_presets.sql) needs a
 * live database this sandbox does not have; see this session's report for that honest caveat.
 * Run via scripts/verify-parallax-local-ui.mjs (which runs every `*-browser.local.spec.ts`).
 */
import { test, expect } from "playwright/test";

test("a preset captured from one element really applies to a different element through the real op pipeline", async ({ page }) => {
  await page.goto("/qa/builder-appearance");
  const fixture = page.getByTestId("creative-preset-fixture");
  await expect(fixture.getByTestId("preset-target-motion")).toHaveText("Target motion: null");
  await expect(fixture.getByTestId("preset-target-parallax")).toHaveText("Target parallax: null");
  await fixture.getByTestId("preset-capture").click();
  await expect(fixture.getByRole("status")).toContainText("Captured:");
  await fixture.getByTestId("preset-apply").click();
  await expect(fixture.getByRole("status")).toHaveText("Applied to target.");
  await expect(fixture.getByTestId("preset-target-motion")).toContainText('"preset":"fade"');
  await expect(fixture.getByTestId("preset-target-parallax")).toContainText('"ySpeed":0.42');
});
