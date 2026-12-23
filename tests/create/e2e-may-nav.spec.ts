/**
 * May Lècor owner experience via maylecor-fixture?owner=1: original sticker
 * illustrations in the pop-up navigation (no emoji glyphs) and the pink paper
 * page wipe on internal links (skipped under reduced motion).
 */
import { test, expect } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const PAGE = `${BASE_URL}/create/demo/maylecor-fixture?page=music&owner=1`;
async function served() {
  try { return (await fetch(PAGE, { signal: AbortSignal.timeout(8000), redirect: "manual" })).status === 200; } catch { return false; }
}
const EMOJI = /\p{Emoji_Presentation}/u; // colour emoji glyphs (arrows like ↗ are fine)

test.describe("May Lècor navigation", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, "May fixture not served"); });

  test("desktop pop-up menu uses original illustrations", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(PAGE, { waitUntil: "networkidle" });
    const nav = page.getByRole("navigation", { name: "Site" });
    await nav.locator(".ms-jewel > button").first().click();
    const orbit = nav.locator(".ms-orbit");
    await expect(orbit).toBeVisible();
    expect(await orbit.locator("svg.ms-sticker-icon").count()).toBeGreaterThanOrEqual(5);
    expect(EMOJI.test((await nav.textContent()) ?? "")).toBe(false);
    const kinds = await orbit.locator("svg.ms-sticker-icon").evaluateAll((els) => els.map((e) => e.getAttribute("data-icon")));
    expect(new Set(kinds).size).toBe(kinds.length); // each page gets its own drawing
  });

  test("phone drawer uses the same illustrations", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE, { waitUntil: "networkidle" });
    await page.locator(".may-toggle").click();
    const drawer = page.getByRole("navigation", { name: "Site pages" });
    await expect(drawer).toBeVisible();
    expect(await drawer.locator("svg.ms-sticker-icon").count()).toBeGreaterThanOrEqual(4);
    expect(EMOJI.test((await drawer.textContent()) ?? "")).toBe(false);
  });

  test("internal links roll the page wipe; reduced motion goes straight there", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(PAGE, { waitUntil: "networkidle" });
    await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "Press" }).click();
    await expect(page.locator(".may-wipe[data-phase=cover]")).toBeVisible();
    await page.waitForURL(/press/);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(PAGE, { waitUntil: "networkidle" });
    await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "Press" }).click();
    await page.waitForURL(/press/);
    expect(await page.locator(".may-wipe").count()).toBe(0);
  });
});
