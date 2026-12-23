/**
 * DKLNS campaign board (CampaignBoard block) in Chrome via the dev-only
 * dklns-fixture (owned media only: May Lècor artwork, KEBU renders, original
 * posters). Pan, zoom, card drag, filters, case transition and index view.
 */
import { test, expect, type Page } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/dklns-fixture`;
async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(8000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="dklns"');
  } catch { return false; }
}
const world = (page: Page) => page.locator(".cb-world").evaluate((el) => (el as HTMLElement).style.transform);

test.describe("DKLNS campaign board", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `dklns fixture not served at ${BASE_URL}`); });

  for (const v of [{ w: 1440, h: 900 }, { w: 820, h: 1180 }, { w: 390, h: 844 }]) {
    test(`pan, zoom, filter and open a case at ${v.w}px`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      await page.setViewportSize({ width: v.w, height: v.h });
      await page.goto(FIXTURE, { waitUntil: "networkidle" });
      await expect(page.locator(".cb-card")).toHaveCount(9);

      // Drag the empty board: it pans.
      const vp = (await page.locator(".cb-viewport").boundingBox())!;
      const before = await world(page);
      await page.mouse.move(vp.x + 8, vp.y + vp.height - 120);
      await page.mouse.down();
      await page.mouse.move(vp.x + 120, vp.y + vp.height - 260, { steps: 6 });
      await page.mouse.up();
      await expect.poll(() => world(page)).not.toBe(before);

      const scale = async () => Number((await world(page)).match(/scale\(([\d.]+)/)![1]);
      const z0 = await scale();
      await page.getByRole("button", { name: "Zoom in" }).click();
      await expect.poll(scale).toBeGreaterThan(z0);

      await page.getByRole("group", { name: "Filter projects" }).getByRole("button", { name: /^3D/ }).click();
      await expect(page.locator(".cb-card[data-dim=false]")).toHaveCount(2);
      const card = page.getByRole("button", { name: /KD001 cabin, 3D\. Open case/ });
      await card.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("dialog", { name: "KD001 cabin case" })).toBeVisible();
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("button", { name: "Next →" }).click();
      await expect(dialog.getByRole("heading")).toHaveText("The label door");
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
      await expect(card).toBeFocused();
      expect(errors).toEqual([]);
    });
  }

  test("cards can be dragged and reset; arrow keys pan; index view lists every project", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    const card = page.locator(".cb-card").nth(3);
    const left0 = await card.evaluate((el) => (el as HTMLElement).style.left);
    const b = (await card.boundingBox())!;
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 - 200, b.y + b.height / 2 + 80, { steps: 8 });
    await page.mouse.up();
    await expect(page.getByRole("dialog")).toBeHidden();
    expect(await card.evaluate((el) => (el as HTMLElement).style.left)).not.toBe(left0);
    await page.getByRole("button", { name: "Fit" }).click();
    expect(await card.evaluate((el) => (el as HTMLElement).style.left)).toBe(left0);

    await page.locator(".cb-viewport").focus();
    const t0 = await world(page);
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("-");
    expect(await world(page)).not.toBe(t0);

    await page.getByRole("button", { name: "Index" }).click();
    await expect(page.locator(".cb-index li")).toHaveCount(9);
    await page.locator(".cb-index button").filter({ hasText: "Dakar Nights" }).click();
    await expect(page.getByRole("dialog", { name: "Dakar Nights case" })).toBeVisible();
  });
});
