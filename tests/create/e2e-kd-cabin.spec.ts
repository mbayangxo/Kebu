/**
 * K-Direction look-around cabin in Chrome via the dev-only fixture (kd-fixture).
 * Skips where the fixture isn't served; this is not a hosted pass.
 */
import { test, expect, type Page } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/kd-fixture`;

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(5000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="kd"');
  } catch { return false; }
}
const worldTransform = (page: Page) => page.getByTestId("kd-world").evaluate((el) => (el as HTMLElement).style.transform);
async function board(page: Page) {
  await page.goto(FIXTURE, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Enter the cabin/ }).click();
  await expect(page.getByRole("dialog", { name: "Explore the K Direction cabin" })).toBeVisible();
}

test.describe("K-Direction cabin", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `K-Direction fixture not served at ${BASE_URL}`); });

  for (const v of [{ w: 1440, h: 900 }, { w: 820, h: 1180 }, { w: 390, h: 844 }]) {
    test(`destinations fly the camera, print the pass and keep controls clear at ${v.w}px`, async ({ page }) => {
      const errors: string[] = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(e.message));
      await page.setViewportSize({ width: v.w, height: v.h });
      await board(page);
      const nav = page.getByRole("navigation", { name: "Cabin destinations" });
      const start = await worldTransform(page);
      await nav.getByRole("button", { name: "Artists" }).click();
      await expect.poll(() => worldTransform(page)).not.toBe(start);
      expect(await worldTransform(page)).toContain("scale(1.85)");
      const pass = page.getByRole("complementary", { name: /Boarding pass: May Lècor/ });
      await expect(pass).toContainText("KD001");
      await expect(page.getByRole("link", { name: /Enter May’s world/ })).toHaveAttribute("href", "https://www.maylecor.com/");
      await page.waitForTimeout(1000); // print animation
      // Every destination button stays clickable (not covered by the boarding pass).
      for (const name of ["Cabin", "Artists", "Destinations", "The label", "Contact"]) {
        const box = (await nav.getByRole("button", { name }).boundingBox())!;
        const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.textContent, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
        expect(hit, name).toBe(name);
      }
      await nav.getByRole("button", { name: "The label" }).click();
      await expect(pass).toBeHidden();
      await expect(page.locator(".kd-console h2")).toHaveText("K Direction");
      expect(errors).toEqual([]);
    });
  }

  test("look around with drag and arrow keys, hotspots on the photo, Escape returns focus", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await board(page);
    const before = await worldTransform(page);
    const stage = (await page.locator(".kd-stage").boundingBox())!;
    await page.mouse.move(stage.x + stage.width * 0.7, stage.y + stage.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(stage.x + stage.width * 0.3, stage.y + stage.height * 0.3, { steps: 8 });
    await page.mouse.up();
    expect(await worldTransform(page)).not.toBe(before);
    await page.getByRole("button", { name: "Next →" }).focus();
    const keyStart = await worldTransform(page);
    await page.keyboard.press("ArrowLeft");
    expect(await worldTransform(page)).not.toBe(keyStart);
    // Hotspot on the photo selects the same stop as the destination button.
    await page.locator(".kd-spot[title='Cabin door: the label']").click();
    await expect(page.locator(".kd-console h2")).toHaveText("K Direction");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByRole("button", { name: /Enter the cabin/ })).toBeFocused();
  });

  test("reduced motion: no fly-through animation, every stop still reachable", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await board(page);
    expect(await page.getByTestId("kd-world").evaluate((el) => getComputedStyle(el).transitionDuration)).toBe("0s");
    await page.getByRole("navigation", { name: "Cabin destinations" }).getByRole("button", { name: "Contact" }).click();
    await expect(page.getByRole("link", { name: /Contact the team/ })).toBeVisible();
  });
});
