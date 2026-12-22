/**
 * Visual chapters (gallery layout "chapters") on For The Mayjor Good's Service
 * page via the dev-only fixture: pinned scroll story with layered original
 * illustrations on desktop, a jump rail, and a stacked story on phones and
 * under reduced motion.
 */
import { test, expect, type Page } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const PAGE = `${BASE_URL}/create/demo/mayjor-fixture?page=service`;

async function served() {
  try {
    const res = await fetch(PAGE, { signal: AbortSignal.timeout(8000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('class="vch"');
  } catch { return false; }
}
const activeTitle = (page: Page) => page.locator('.vch-chapter[data-active="true"] h3');
async function scrollStoryTo(page: Page, f: number) {
  await page.evaluate((frac) => {
    const el = document.querySelector<HTMLElement>(".vch")!;
    const top = el.getBoundingClientRect().top + scrollY;
    window.scrollTo(0, top + (el.offsetHeight - innerHeight) * frac);
  }, f);
}

test.describe("Visual chapters", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `Mayjor fixture not served at ${BASE_URL}`); });

  test("desktop pins the story; scrolling and the rail move between illustrated chapters", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(PAGE, { waitUntil: "networkidle" });
    const vch = page.locator(".vch");
    await expect(vch).toHaveAttribute("data-pinned", "true");
    await scrollStoryTo(page, 0);
    await expect(activeTitle(page)).toHaveText("School supplies");
    await scrollStoryTo(page, 0.8); // 0.8 × (6 − 1) = chapter 5
    await expect(activeTitle(page)).toHaveText("Monthly groceries");
    // The section stays on screen (pinned) while chapters change.
    const box = await page.locator(".vch-sticky").boundingBox();
    expect(Math.abs(box!.y)).toBeLessThan(2);
    // Rail: jump to Orphans; only the active chapter is exposed to assistive tech.
    const rail = page.getByRole("navigation", { name: /How we serve — jump to/ });
    await rail.getByRole("button", { name: "Orphans" }).click();
    await expect(activeTitle(page)).toHaveText("Orphans");
    await expect(rail.getByRole("button", { name: "Orphans" })).toHaveAttribute("aria-current", "step");
    await expect(page.locator('.vch-chapter:not([aria-hidden="true"])')).toHaveCount(1);
    await expect(page.getByRole("img", { name: "Illustration: Orphans" })).toBeVisible();
    expect(errors).toEqual([]);
  });

  for (const v of [{ w: 390, h: 844, motion: "no-preference" as const }, { w: 1440, h: 900, motion: "reduce" as const }]) {
    test(`stacked story at ${v.w}px (${v.motion} motion): every chapter readable, no pinning`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion: v.motion });
      await page.setViewportSize({ width: v.w, height: v.h });
      await page.goto(PAGE, { waitUntil: "networkidle" });
      await expect(page.locator(".vch")).toHaveAttribute("data-pinned", "false");
      const titles = page.locator(".vch-chapter h3");
      await expect(titles).toHaveText(["School supplies", "SST & talibés", "Food & shower", "Medical & clinics", "Monthly groceries", "Orphans"]);
      await titles.nth(5).scrollIntoViewIfNeeded();
      await expect(titles.nth(5)).toBeVisible();
      await expect(page.locator(".vch-rail")).toBeHidden();
      const width = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(width).toBeLessThanOrEqual(v.w);
    });
  }
});
