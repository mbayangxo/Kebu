/**
 * Real-browser verification of K-Direction's real live home — the "K-Direction
 * Airlines / KD001 / Taking flight." hero, the real native 3D cabin (<Cabin/>),
 * boarding pass, departures and artist feature — against the dev-only QA
 * fixture at `/qa/builder-appearance` (app/qa/builder-appearance/kdirection-flight-fixture.tsx).
 *
 * This is the real gap this batch closes: the live design used to be rendered
 * by a component hardcoded to one literal projectId+sectionId, with zero props
 * — the Builder editor for that project showed a totally different design.
 * The fixture renders the SAME `KdirectionHomeLayout` component twice, from
 * the same state, once in editor mode and once live, so a real edit made on
 * the editor pane is provably visible, unchanged, on the live pane.
 */
import { test, expect } from "playwright/test";
import { defaultKdirectionFlightProps } from "@/lib/create/kdirection-defaults";

const flight = defaultKdirectionFlightProps();

test.describe("K-Direction — real live flight home, real browser", () => {
  test("the real headline, boarding pass and departures are all actually on screen, in both editor and live panes", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    for (const testId of ["kdirection-flight-editor", "kdirection-flight-live"]) {
      const pane = page.getByTestId(testId);
      await expect(pane.getByText(flight.headlineLine1, { exact: true }).first()).toBeVisible();
      await expect(pane.getByText(flight.headlineLine2, { exact: true }).first()).toBeVisible();
      await expect(pane.getByText(flight.flightCode, { exact: true }).first()).toBeVisible();
      await expect(pane.getByRole("link", { name: new RegExp(flight.bookingLabel) })).toHaveAttribute(
        "href",
        `mailto:${flight.bookingEmail}`,
      );
    }
    // The artist links render as real <a> hrefs live, and as the real editable
    // label/href text inputs in editor mode (same pattern collagePhotos already use).
    const livePane = page.getByTestId("kdirection-flight-live");
    for (const link of flight.artistLinks) {
      await expect(livePane.getByRole("link", { name: link.label })).toHaveAttribute("href", link.href);
    }
    const editorPane = page.getByTestId("kdirection-flight-editor");
    await expect(editorPane.locator(".kd-edit-link input").first()).toHaveValue(flight.artistLinks[0]!.label);
  });

  test("the real 3D cabin opens in both panes (not a static image) — flight KD001, boarding pass copy visible", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    // This QA page stacks many fixtures and keeps reconciling for a moment after
    // load (same settle-time lesson as every other *-browser.local.spec.ts here) —
    // clicking the cabin's real <dialog>.showModal() trigger too early can miss.
    await page.waitForTimeout(2000);
    for (const testId of ["kdirection-flight-editor", "kdirection-flight-live"]) {
      const pane = page.getByTestId(testId);
      // The cabin is a real <dialog>; a visitor opens it, the same way they would live.
      await pane.getByRole("button", { name: /Enter the cabin/ }).click();
      await expect(pane.getByText(/Welcome aboard/i)).toBeVisible();
      await expect(pane.getByText(/Flight KD001/)).toBeVisible();
      // showModal() is genuinely modal — it blocks the rest of the page (including the
      // other pane's own trigger) until closed, exactly as it should live.
      await page.keyboard.press("Escape");
      await expect(pane.getByText(/Welcome aboard/i)).toBeHidden();
    }
  });

  test("a real inspector-style edit on the editor pane shows up, unchanged, on the live pane — the editor/live mismatch is closed", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    await page.waitForTimeout(1000);
    const editorPane = page.getByTestId("kdirection-flight-editor");
    const livePane = page.getByTestId("kdirection-flight-live");

    // Edit the artist name directly in the editor pane's always-visible artist-feature
    // section (a real contentEditable field wired to onPatchSection, not a form
    // submitted elsewhere — the boarding-pass h2 carries the same name but is only
    // shown once the visitor opens the boarding pass) and confirm the SAME component,
    // live, reflects it at once.
    const editableName = editorPane.locator('#artist-feature h2 [contenteditable="true"]').first();
    await expect(editableName).toHaveText(flight.boardingArtistName);
    await editableName.click();
    await editableName.evaluate((el) => {
      el.textContent = "KD Test Artist";
    });
    await editableName.press("Enter"); // commits (blur), per onSingleLineKeyDown

    await expect(editorPane.locator("#artist-feature h2", { hasText: "KD Test Artist" })).toBeVisible();
    await expect(livePane.locator("#artist-feature h2", { hasText: "KD Test Artist" })).toBeVisible();
    // The live pane never renders a contentEditable surface.
    await expect(livePane.locator('[contenteditable="true"]')).toHaveCount(0);
  });
});
