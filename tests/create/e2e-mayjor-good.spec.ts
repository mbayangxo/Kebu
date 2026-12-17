/**
 * For The Mayjor Good: real SiteRenderer in Chrome via the dev-only fixture
 * (app/create/demo/mayjor-fixture). Skips where the fixture isn't served, so a
 * hosted preview never reports this as a hosted pass.
 */
import { test, expect } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/mayjor-fixture`;
const PAGES = ["home", "mission", "art", "opportunity", "service", "impact", "updates", "contact"] as const;

async function served() {
  try {
    const res = await fetch(`${FIXTURE}?page=home`, { signal: AbortSignal.timeout(5000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="mayjor"');
  } catch { return false; }
}

test.describe("For The Mayjor Good standalone site", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `Mayjor fixture not served at ${BASE_URL}`); });

  for (const viewport of [{ w: 390, h: 844 }, { w: 820, h: 1180 }, { w: 1440, h: 900 }]) {
    test(`all pages render cleanly at ${viewport.w}px with no giving flow`, async ({ page }) => {
      await page.setViewportSize({ width: viewport.w, height: viewport.h });
      const errors: string[] = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(e.message));
      for (const slug of PAGES) {
        await page.goto(`${FIXTURE}?page=${slug}`, { waitUntil: "networkidle" });
        expect(await page.locator("[data-fixture-page]").getAttribute("data-fixture-page")).toBe(slug);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), slug).toBeLessThanOrEqual(1);
        const text = (await page.locator("body").innerText()).toLowerCase();
        expect(text, slug).not.toMatch(/donat|give toward|your gift|replace with/);
      }
      expect(errors).toEqual([]);
    });
  }

  test("home scene animates May's cutout with scroll and keeps the mission link usable in reduced motion", async ({ page }) => {
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    const cutout = page.locator('.kscene .ks-layer img[src="/templates/maylecor/may-figure.png"]').locator("..");
    const left = () => cutout.evaluate((el) => parseFloat((el as HTMLElement).style.left));
    await page.evaluate(() => { const s = document.querySelector(".kscene") as HTMLElement; window.scrollTo(0, s.getBoundingClientRect().top + scrollY); });
    await page.waitForTimeout(150);
    const start = await left();
    await page.evaluate(() => { const s = document.querySelector(".kscene") as HTMLElement; window.scrollTo(0, s.getBoundingClientRect().top + scrollY + (s.offsetHeight - innerHeight) * 0.5); });
    await expect.poll(left).toBeGreaterThan(start + 10);

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload({ waitUntil: "networkidle" });
    await expect.poll(left).toBe(70);
    await expect(page.locator(".kscene").getByRole("link", { name: "Our mission" })).toHaveAttribute("href", "/create/demo/mayjor-fixture/mission");
  });

  test("contact uses the real form and updates use the site's own accent", async ({ page }) => {
    await page.goto(`${FIXTURE}?page=contact`, { waitUntil: "networkidle" });
    await expect(page.getByLabel(/Email/).first()).toBeVisible();
    await expect(page.locator("select")).toContainText("Youth jobs");
    await expect(page.locator('a[href*="wa.me"], a[href^="tel:"]')).toHaveCount(0);
    const join = page.getByRole("button", { name: "Subscribe" });
    expect(await join.evaluate((b) => getComputedStyle(b).backgroundColor)).toBe("rgb(233, 0, 107)");
  });
});
