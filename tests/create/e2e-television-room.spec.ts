/**
 * NDAOAN House 3D screening room (TelevisionRoom block) in Chrome via the
 * dev-only ndaoan-fixture: original vintage TV, gallery items as channels on
 * the 3D glass, remote-style controls, power, guide and the flat fallback.
 * Channel art in the fixture is original test cards (the real film stills
 * are served from NDAOAN's own host).
 */
import { test, expect, type Page } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/ndaoan-fixture`;

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(8000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="ndaoan"');
  } catch { return false; }
}
async function open(page: Page) {
  await page.goto(FIXTURE, { waitUntil: "networkidle" });
  await expect(page.getByTestId("space-stage")).toHaveAttribute("data-ready", "true", { timeout: 120_000 });
}
const heading = (page: Page) => page.locator(".kebu-space-console h3");

test.describe("NDAOAN screening room", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `ndaoan fixture not served at ${BASE_URL}`); });
  test.slow();

  for (const v of [{ w: 1440, h: 900 }, { w: 820, h: 1180 }, { w: 390, h: 844 }]) {
    test(`channels play on the 3D television and the remote works at ${v.w}px`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.setViewportSize({ width: v.w, height: v.h });
      await open(page);
      const screen = page.getByTestId("space-screen");
      await expect.poll(() => screen.evaluate((el) => (el as HTMLElement).style.transform)).toMatch(/^matrix3d\(/);
      const box = (await screen.boundingBox())!;
      expect(box.width).toBeGreaterThan(40);
      await expect(heading(page)).toHaveText("House ident");

      await page.getByRole("button", { name: "Next channel" }).click();
      await expect(heading(page)).toHaveText("Last Crossing");
      await expect(page.getByRole("link", { name: "Watch ↗" })).toHaveAttribute("href", "https://example.com/last-crossing");
      await expect(screen.locator("img")).toHaveAttribute("src", /^data:image\/svg/);

      await page.getByRole("button", { name: "Previous channel" }).focus();
      await page.keyboard.press("4");
      await expect(heading(page)).toHaveText("Study 01");
      await page.keyboard.press("PageDown");
      await expect(heading(page)).toHaveText("KD001");

      await page.getByRole("button", { name: "Power off" }).click();
      await expect(page.locator(".kebu-tv-room")).toHaveAttribute("data-power", "off");
      await expect(heading(page)).toHaveText("Off air");
      await page.getByRole("button", { name: "Power on" }).click();
      await expect(heading(page)).toHaveText("KD001");

      for (const name of ["Previous channel", "Next channel", "Room", "Up close"]) {
        const b = (await page.getByRole("button", { name, exact: true }).boundingBox())!;
        const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("button")?.getAttribute("aria-label") ?? document.elementFromPoint(x, y)?.textContent, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
        expect([name, name === "Previous channel" ? "CH −" : name === "Next channel" ? "CH +" : name]).toContain(hit);
      }
      expect(errors).toEqual([]);
    });
  }

  test("channel knob in the scene, guide filter, and the flat fallback", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page);
    await page.waitForTimeout(1200);
    const knob = page.locator(".kebu-space-spot[title='Channel knob']");
    await expect(knob).toHaveAttribute("data-visible", "true");
    await knob.click();
    await expect(heading(page)).toHaveText("Last Crossing");

    await page.getByText("Channel guide (5)").click();
    await page.getByRole("group", { name: "Filter channels" }).getByRole("button", { name: "Partners" }).click();
    const guide = page.locator(".kebu-tv-guide ol button");
    await expect(guide).toHaveCount(2);
    await guide.filter({ hasText: "The label" }).click();
    await expect(heading(page)).toHaveText("The label");

    await page.getByRole("button", { name: "Flat view" }).click();
    await expect(page.getByTestId("space-stage")).toHaveCount(0);
    await expect(page.locator(".ig-television")).toBeVisible();
  });

  test("reduced motion: no static between channels", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1024, height: 700 });
    await open(page);
    await page.getByRole("button", { name: "Next channel" }).click();
    await expect(page.locator(".kebu-tv-picture")).toHaveAttribute("data-tuning", "false");
    await expect(heading(page)).toHaveText("Last Crossing");
  });
});
