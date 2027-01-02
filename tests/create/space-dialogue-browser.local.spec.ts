/**
 * Real-browser proof for ledger D34 characters/dialogue: a visitor can
 * click a person in the live WebGL room and read their lines, and the
 * text-view fallback offers the same conversation.
 */
import { test, expect } from "playwright/test";

test.describe("Space characters and dialogue — real browser (ledger D34)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/qa/space-dialogue");
    await expect(page.locator('[data-testid="space-stage"][data-ready="true"]')).toBeVisible({ timeout: 30_000 });
  });

  test("clicking the person opens the first spoken line, Next advances, Close ends", async ({ page }) => {
    const canvas = page.locator('[data-testid="space-stage"] canvas');
    await canvas.scrollIntoViewIfNeeded();
    const box = await canvas.boundingBox();
    if (!box) throw new Error("Dialogue stage canvas has no bounding box");
    await canvas.click({ position: { x: box.width / 2, y: box.height / 2 } });
    const dialogue = page.getByTestId("space-dialogue");
    await expect(dialogue).toBeVisible({ timeout: 5000 });
    await expect(dialogue).toContainText("Amina");
    await expect(dialogue).toContainText("Welcome in. The kitchen is ready when you are.");
    await dialogue.getByRole("button", { name: "Next" }).click();
    await expect(dialogue).toContainText("Ask me if you want a table by the window.");
    await dialogue.getByRole("button", { name: "Close" }).click();
    await expect(dialogue).toHaveCount(0);
  });

  test("the text view can start the same conversation without WebGL picking", async ({ page }) => {
    await page.getByRole("button", { name: "Text view" }).click();
    await expect(page.locator('[data-state="list"]')).toBeVisible();
    await page.getByRole("button", { name: "Talk to Amina" }).click();
    const dialogue = page.getByTestId("space-dialogue");
    await expect(dialogue).toBeVisible();
    await expect(dialogue).toContainText("Welcome in. The kitchen is ready when you are.");
  });
});
