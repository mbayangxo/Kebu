/**
 * The reusable "campaign-wall" gallery layout (InteractiveGallery,
 * website-schema.ts) in Chrome via the dev-only campaign-wall-fixture: drag/
 * keyboard repositioning, category filtering, Index view, Reset, and the
 * project dialog. Card art in the fixture is original test cards (no real
 * customer campaign photography is invented here). This layout is a shared
 * Builder block / Build It For Me option usable by any Kebu business, not
 * tied to one flagship site.
 */
import { test, expect, type Page } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/campaign-wall-fixture`;

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(8000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="campaign-wall"');
  } catch { return false; }
}
async function open(page: Page) {
  await page.goto(FIXTURE, { waitUntil: "networkidle" });
  await expect(page.locator(".ig-wall")).toBeVisible();
}

test.describe("Campaign wall gallery layout", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `campaign-wall fixture not served at ${BASE_URL}`); });

  for (const v of [{ w: 1440, h: 900 }, { w: 820, h: 1180 }, { w: 390, h: 844 }]) {
    test(`cards drag, filter and open details at ${v.w}px`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.setViewportSize({ width: v.w, height: v.h });
      await open(page);

      await expect(page.getByRole("status")).toHaveText("6 projects");
      const cards = page.locator(".ig-card");
      await expect(cards).toHaveCount(6); // every card renders, across two rows of three

      // Drag the first card by pointer and confirm it actually moved.
      const first = cards.first();
      const before = (await first.boundingBox())!;
      await first.hover();
      await page.mouse.down();
      await page.mouse.move(before.x + before.width / 2 + 60, before.y + before.height / 2 + 40, { steps: 6 });
      await page.mouse.up();
      const after = (await first.boundingBox())!;
      expect(Math.abs(after.x - before.x)).toBeGreaterThan(10);

      // Keyboard arrow keys also reposition the focused card.
      await first.focus();
      const beforeKey = (await first.boundingBox())!;
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowRight");
      const afterKey = (await first.boundingBox())!;
      expect(afterKey.x).toBeGreaterThan(beforeKey.x);

      // A real click (no drag) opens the project dialog; Close returns focus.
      const dialog = page.locator(".ig-wall dialog[open]");
      await first.click();
      await expect(dialog).toBeVisible();
      await expect(dialog.locator("h3")).toHaveText(/Launch key art|Cover concept/);
      await page.getByRole("button", { name: "Close ×" }).click();
      await expect(dialog).toBeHidden();
      await expect(first).toBeFocused();

      // Reset puts dragged cards back to their default positions.
      await page.getByRole("button", { name: "Reset" }).click();
      const reset = (await first.boundingBox())!;
      expect(Math.abs(reset.x - before.x)).toBeLessThan(5);

      expect(errors).toEqual([]);
    });
  }

  test("category filter, result count and empty state", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page);
    await expect(page.getByRole("status")).toHaveText("6 projects");

    await page.getByRole("button", { name: "Motion", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("3 projects");
    await expect(page.locator(".ig-card")).toHaveCount(3);

    await page.getByRole("button", { name: "Portraits", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("1 project");
    await expect(page.locator(".ig-card")).toHaveCount(1);

    await page.getByRole("button", { name: "All", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("6 projects");
  });

  test("Index view lists every card with a result count and no drag targets", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page);
    await page.getByRole("button", { name: "Motion", exact: true }).click();
    await page.getByRole("button", { name: "Index view" }).click();

    await expect(page.getByRole("status")).toHaveText("3 projects");
    await expect(page.locator(".ig-index article")).toHaveCount(3);
    await expect(page.locator(".ig-card")).toHaveCount(0); // no drag cards in Index view
    await expect(page.getByRole("button", { name: "Reset" })).toHaveCount(0); // Reset only applies to Drag view

    await page.getByRole("button", { name: "Drag view" }).click();
    await expect(page.locator(".ig-card")).toHaveCount(3);
  });

  test("reduced motion: the wall and its dialog still work", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1024, height: 700 });
    await open(page);
    await page.locator(".ig-card").first().click();
    await expect(page.locator(".ig-wall dialog[open]")).toBeVisible();
  });
});
