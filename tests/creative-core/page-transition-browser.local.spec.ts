/**
 * Real-browser verification of native page transitions. Two permanent dev-only routes
 * (app/qa/page-transition/page.tsx and .../b/page.tsx) are linked by a plain `<a href>` — a
 * genuine full-page navigation, the same kind every published Kebu site page uses — and the
 * inspector control lives in the dev-only /qa/builder-appearance fixture
 * (app/qa/builder-appearance/page-transition-fixture.tsx). Exercises the real
 * lib/creative-core/page-transition.ts CSS generator and the real `updatePage` op, never a
 * simulation of what the browser's cross-document View Transition would do. Run via
 * scripts/verify-page-transition-local-ui.mjs; never discovered by the default
 * playwright.config.ts (same convention as every other .local.spec.ts).
 */
import { test, expect } from "playwright/test";

test.describe("native page transitions — real browser verification", () => {
  test("a real cross-document view transition fires on real page navigation, using the real creative-core CSS", async ({ page }) => {
    await page.goto("/qa/page-transition");
    await expect(page.getByTestId("page-transition-marker")).toHaveText("Page A");
    let pageswapFired = false;
    await page.exposeFunction("__report", () => { pageswapFired = true; });
    await page.evaluate(() => window.addEventListener("pageswap", () => (window as unknown as { __report: () => void }).__report()));
    const css = await page.evaluate(() =>
      Array.from(document.styleSheets)
        .flatMap((s) => { try { return Array.from(s.cssRules).map((r) => r.cssText); } catch { return []; } })
        .join("\n"));
    expect(css).toContain("::view-transition-old(root)");
    expect(css).toContain("translateX(-48px)"); // this fixture is configured as "slide-left"
    await page.getByTestId("go-to-b").click();
    await page.waitForURL("**/qa/page-transition/b");
    await expect(page.getByTestId("page-transition-marker")).toHaveText("Page B");
    await page.waitForTimeout(200);
    expect(pageswapFired).toBe(true);
  });

  test("a page with no transition configured never opts in (no meta tag, ordinary instant navigation)", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const hasMeta = await page.evaluate(() => document.querySelector('meta[name="view-transition"]') !== null);
    expect(hasMeta).toBe(false);
  });

  test("the page-transition inspector control applies through the real op pipeline", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("page-transition-fixture");
    await expect(fixture.getByTestId("page-transition-current")).toHaveText("Current: null");
    await fixture.locator("summary", { hasText: "Page transition" }).click();
    await fixture.locator("select").selectOption("dissolve");
    await expect(fixture.getByRole("status")).toContainText(/Change page transition/);
    await expect(fixture.getByTestId("page-transition-current")).toContainText('"kind":"dissolve"');
    const duration = fixture.locator('input[type="number"]');
    await duration.fill("900");
    await duration.blur();
    await expect(fixture.getByTestId("page-transition-current")).toContainText('"durationMs":900');
    // Setting back to "none" clears it entirely — a true no-op, not a stored no-op record.
    await fixture.locator("select").selectOption("none");
    await expect(fixture.getByTestId("page-transition-current")).toHaveText("Current: null");
  });
});
