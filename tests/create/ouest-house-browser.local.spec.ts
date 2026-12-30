/**
 * Real-browser verification of OUEST's "The House" portal — the first real
 * slice of the sixth flagship acceptance project
 * (`docs/product/KEBU-OUEST-ACCEPTANCE-GATE.md`) — against the dev-only QA
 * fixture at `/qa/builder-appearance` (same convention as every other
 * `*-browser.local.spec.ts` here, e.g. `kdirection-flight-browser.local.spec.ts`).
 *
 * Proves, in a real Chromium: the real editorial content renders (not a
 * generic template — the brand name, kicker, UNESCO-grounded spread and copy
 * are all actually on screen); the page-turn interaction actually moves
 * between spreads via both the Next/Previous buttons and the ArrowRight/
 * ArrowLeft keys; and a real edit made in editor mode (contentEditable +
 * onPatchSection) shows up, unchanged, on the live pane — the same
 * editor/live parity K-Direction's flight home already proves.
 */
import { test, expect } from "playwright/test";
import { defaultOuestHouseProps } from "@/lib/create/ouest-defaults";

const house = defaultOuestHouseProps();

test.describe("OUEST — The House, real browser", () => {
  test("the real brand name, kicker and cover spread are on screen in both editor and live panes", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    // This QA page stacks many fixtures and keeps reconciling for a moment after load
    // (same settle-time lesson as every other *-browser.local.spec.ts here) — interacting
    // too early can miss.
    await page.waitForTimeout(1000);
    for (const testId of ["ouest-house-editor", "ouest-house-live"]) {
      const pane = page.getByTestId(testId);
      await expect(pane.getByText(house.brandName, { exact: true }).first()).toBeVisible();
      await expect(pane.getByText(house.kicker, { exact: true }).first()).toBeVisible();
      await expect(pane.getByText(house.spreads[0]!.title, { exact: true })).toBeVisible();
    }
  });

  test("Next/Previous real page-turn moves between spreads, including the real UNESCO-cited craft spread", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    await page.waitForTimeout(1000);
    const livePane = page.getByTestId("ouest-house-live");
    await expect(livePane.getByText(house.spreads[0]!.title, { exact: true })).toBeVisible();

    await livePane.getByRole("button", { name: "Next →" }).click();
    await expect(livePane.getByText(house.spreads[1]!.title, { exact: true })).toBeVisible();
    // The craft spread's real external citation — a genuine UNESCO link, not a placeholder href.
    await expect(livePane.getByRole("link", { name: /UNESCO record/ })).toHaveAttribute(
      "href",
      house.spreads[1]!.sourceHref!,
    );

    await livePane.getByRole("button", { name: "← Previous" }).click();
    await expect(livePane.getByText(house.spreads[0]!.title, { exact: true })).toBeVisible();
  });

  test("ArrowRight/ArrowLeft keys also turn the page", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    await page.waitForTimeout(1000);
    const livePane = page.getByTestId("ouest-house-live");
    await livePane.click();
    await page.keyboard.press("ArrowRight");
    await expect(livePane.getByText(house.spreads[1]!.title, { exact: true })).toBeVisible();
    await page.keyboard.press("ArrowLeft");
    await expect(livePane.getByText(house.spreads[0]!.title, { exact: true })).toBeVisible();
  });

  test("a real inline edit on the editor pane shows up, unchanged, on the live pane", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    await page.waitForTimeout(1000);
    const editorPane = page.getByTestId("ouest-house-editor");
    const livePane = page.getByTestId("ouest-house-live");

    const editableBrand = editorPane.locator('h1[contenteditable="true"]').first();
    await expect(editableBrand).toHaveText(house.brandName);
    await editableBrand.click();
    await editableBrand.evaluate((el) => {
      el.textContent = "OUEST Test Edit";
    });
    await editableBrand.press("Enter"); // commits (blur), per onSingleLineKeyDown

    await expect(editorPane.locator("h1", { hasText: "OUEST Test Edit" })).toBeVisible();
    await expect(livePane.locator("h1", { hasText: "OUEST Test Edit" })).toBeVisible();
    // The live pane never renders a contentEditable surface.
    await expect(livePane.locator('[contenteditable="true"]')).toHaveCount(0);
  });
});
