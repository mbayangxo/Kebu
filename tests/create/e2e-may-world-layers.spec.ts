/**
 * May's live home (MayStory) in Chrome via the dev-only fixture: independently
 * moving background layers, the second photographic cutout and the animated
 * flamingos. Skips where the fixture isn't served; this is not a hosted pass.
 */
import { test, expect, type Page } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/may-home-fixture`;
const LAYERS = [".ms-far", ".ms-sky", ".ms-stripes", ".may-city", ".may-person", ".ms-sticker", ".ms-flamingo"];

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(5000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="may-home"');
  } catch { return false; }
}
async function travelTo(page: Page, f: number) {
  await page.evaluate((f) => {
    const front = document.querySelector(".may-front") as HTMLElement, box = front.parentElement!;
    const stickyTop = Number.parseFloat(getComputedStyle(front).top) || 0;
    scrollTo(0, box.getBoundingClientRect().top + scrollY - stickyTop + (box.offsetHeight - front.offsetHeight) * f);
  }, f);
  await expect.poll(() => page.evaluate(() => Number(getComputedStyle(document.querySelector(".may-front")!).getPropertyValue("--travel")))).toBeCloseTo(f, 3);
  await page.waitForTimeout(800); // CSS transitions on some layers
}
const positions = (page: Page) => page.evaluate((sel) => sel.map((s) => {
  const r = document.querySelector(s)!.getBoundingClientRect(), front = document.querySelector(".may-front")!.getBoundingClientRect();
  return { s, x: Math.round(r.left - front.left), y: Math.round(r.top - front.top) };
}), LAYERS);

test.describe("May's World layered home", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `May home fixture not served at ${BASE_URL}`); });

  test("layers move by different amounts with scroll and return when scrolling back", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await travelTo(page, 0);
    const start = await positions(page);
    await travelTo(page, 1);
    const end = await positions(page);
    const moved = start.map((p, i) => Math.hypot(end[i]!.x - p.x, end[i]!.y - p.y));
    for (const [i, d] of moved.entries()) expect(d, `${LAYERS[i]} moves`).toBeGreaterThan(4);
    // Independent: the layers do not all move by the same amount.
    expect(new Set(moved.map((d) => Math.round(d / 10))).size).toBeGreaterThanOrEqual(4);
    // The flamingos walk left as May's World opens; the cutout sticker comes into view.
    expect(end[6]!.x).toBeLessThan(start[6]!.x - 100);
    expect(Number(await page.locator(".ms-sticker").evaluate((el) => getComputedStyle(el).opacity))).toBe(1);
    await travelTo(page, 0);
    const back = await positions(page);
    back.forEach((p, i) => expect(Math.abs(p.x - start[i]!.x) + Math.abs(p.y - start[i]!.y), `${LAYERS[i]} returns`).toBeLessThanOrEqual(3));
    expect(errors).toEqual([]);
  });

  test("flamingos animate, and reduced motion shows a still composition with the cutout visible", async ({ page }) => {
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    expect(await page.locator(".ms-flamingo .leg-a").first().evaluate((el) => getComputedStyle(el).animationName)).toBe("ms-step");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload({ waitUntil: "networkidle" });
    expect(await page.locator(".ms-flamingo .leg-a").first().evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
    expect(await page.locator(".ms-sticker").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    await expect(page.locator(".may-sign").getByRole("link", { name: "Music" })).toBeVisible();
  });

  test("phone width: no horizontal overflow and navigation stays usable", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await travelTo(page, 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    const music = page.locator(".may-sign").getByRole("link", { name: "Music" });
    await expect(music).toBeVisible();
    const box = (await music.boundingBox())!;
    const topEl = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("a")?.querySelector(":scope > span:not(.may-nav-pop)")?.textContent, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    expect(topEl).toBe("Music");
  });
  test("illustrated chapter previews preserve accessible links and keyboard interaction", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    const music = page.locator(".may-sign").getByRole("link", { name: "Music", exact: true });
    const preview = music.locator(".may-nav-pop");
    expect((await music.getAttribute("href"))?.endsWith("/music")).toBe(true);
    await expect(preview).toBeHidden();
    await music.hover();
    await expect(preview).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(preview).toBeHidden();
    await page.keyboard.press("Tab");
    await music.focus();
    await expect(preview).toBeVisible();
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await preview.evaluate(el => getComputedStyle(el).animationName)).toBe("none");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(preview).toBeHidden();
    await expect(music).toBeVisible();
  });
});
