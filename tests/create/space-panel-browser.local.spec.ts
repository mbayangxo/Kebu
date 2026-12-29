/**
 * Real-browser verification of ledger D34's business-workflow integration
 * on a 3D screen — the structural blocker named for ledger D26 (a real
 * registration flow) and D27 (a real per-visitor generated document) —
 * through `space-interactions.ts`'s new `open-panel` action/`panel`
 * effect and `SpaceSection`'s own real `onPanel`/`panel` props (the same
 * component any customer's site already uses, not a one-off demo).
 *
 * Proves, with a real WebGL canvas and real form input:
 * 1. Clicking a real 3D counter object opens a real, fillable form overlay
 *    (not a static mock-up).
 * 2. Submitting it shows a GENUINELY per-visitor generated document — the
 *    submitted name is echoed back and the confirmation code is derived
 *    from the actual input, not static copy (D27's own acceptance bar).
 * 3. Two different visitors get two different, correctly-corresponding
 *    documents — proving real per-visitor generation, not a fixed output.
 * 4. The panel closes for real, and the counter can be used again.
 */
import { test, expect, type Page } from "playwright/test";

async function clickCounter(page: Page) {
  // Not dead-centre: on this stacked QA page the section's own bottom
  // console panel (heading/body text) grows tall enough to physically
  // cover the canvas's vertical centre, intercepting the click before it
  // ever reaches the canvas — confirmed directly (element-from-point) and
  // fixed by framing the counter above that overlay, in the real
  // fixture's own authored camera; clicking here matches where it
  // actually projects on screen now.
  const canvas = page.locator('[data-space-panel-fixture] [data-testid="space-stage"] canvas');
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("Panel stage canvas has no bounding box");
  await canvas.click({ position: { x: box.width / 2, y: box.height * 0.35 } });
}

test.describe("Form + generated document on a 3D screen — real browser (ledger D34)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    await page.waitForTimeout(1500); // same settle-time lesson as every other *-browser.local.spec.ts here
    await expect(page.locator('[data-testid="space-stage"][data-ready="true"]').first()).toBeVisible({ timeout: 30_000 });
  });

  test("clicking the counter opens a real form; submitting it shows a genuinely per-visitor generated document", async ({ page }) => {
    const fixture = page.locator("[data-space-panel-fixture]");
    await clickCounter(page);

    const dialog = fixture.getByRole("dialog", { name: "Register for the show" });
    await expect(dialog).toBeVisible();
    await dialog.getByTestId("registration-name").fill("Amina Diallo");
    await dialog.getByTestId("registration-email").fill("amina@example.com");
    await dialog.getByTestId("registration-submit").click();

    const confirmed = fixture.getByRole("dialog", { name: "Registration confirmed" });
    await expect(confirmed).toBeVisible();
    await expect(confirmed.getByTestId("document-name")).toHaveText("Amina Diallo");
    const code1 = await confirmed.getByTestId("document-code").innerText();
    expect(code1).toMatch(/^KBU-\d{5}$/);

    // Close it for real, and the counter is usable again.
    await confirmed.getByRole("button", { name: /Close/ }).click();
    await expect(fixture.getByRole("dialog")).toHaveCount(0);

    // A second, different visitor gets a different document — real
    // per-visitor generation, not a fixed output copy-pasted for everyone.
    await clickCounter(page);
    const dialog2 = fixture.getByRole("dialog", { name: "Register for the show" });
    await dialog2.getByTestId("registration-name").fill("Omar Ndiaye");
    await dialog2.getByTestId("registration-email").fill("omar@example.com");
    await dialog2.getByTestId("registration-submit").click();

    const confirmed2 = fixture.getByRole("dialog", { name: "Registration confirmed" });
    await expect(confirmed2.getByTestId("document-name")).toHaveText("Omar Ndiaye");
    const code2 = await confirmed2.getByTestId("document-code").innerText();
    expect(code2).toMatch(/^KBU-\d{5}$/);
    expect(code2).not.toBe(code1); // genuinely different input produced a genuinely different code
  });

  test("the generated code is deterministic for the same input, submitted twice", async ({ page }) => {
    const fixture = page.locator("[data-space-panel-fixture]");
    await clickCounter(page);
    const dialog = fixture.getByRole("dialog", { name: "Register for the show" });
    await dialog.getByTestId("registration-name").fill("Repeat Visitor");
    await dialog.getByTestId("registration-email").fill("repeat@example.com");
    await dialog.getByTestId("registration-submit").click();
    const confirmed = fixture.getByRole("dialog", { name: "Registration confirmed" });
    const firstCode = await confirmed.getByTestId("document-code").innerText();
    await confirmed.getByRole("button", { name: /Close/ }).click();

    await clickCounter(page);
    const dialog2 = fixture.getByRole("dialog", { name: "Register for the show" });
    await dialog2.getByTestId("registration-name").fill("Repeat Visitor");
    await dialog2.getByTestId("registration-email").fill("repeat@example.com");
    await dialog2.getByTestId("registration-submit").click();
    const confirmed2 = fixture.getByRole("dialog", { name: "Registration confirmed" });
    await expect(confirmed2.getByTestId("document-code")).toHaveText(firstCode);
  });
});
