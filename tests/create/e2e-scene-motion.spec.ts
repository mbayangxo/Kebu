/**
 * Scroll-driven Scene Studio motion in Chrome (dev-only fixture). Checks that a
 * layer moves with scroll in both directions and that reduced motion shows the
 * final composition with the link usable. Skips where the fixture isn't served.
 */
import { defaults, productGlb } from "../../lib/studio/product-mesh";
import { test, expect, type Page } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/scene-fixture`;

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(5000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="scene"');
  } catch { return false; }
}
const left = (page: Page) => page.locator(".ks-layer").first().evaluate((el) => parseFloat((el as HTMLElement).style.left));
async function scrollScene(page: Page, fraction: number) {
  await page.evaluate((f) => {
    const scene = document.querySelector(".kscene") as HTMLElement;
    const top = scene.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, top + (scene.offsetHeight - window.innerHeight) * f);
  }, fraction);
  await page.waitForTimeout(150);
}

test.describe("Scene Studio scroll motion", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `Scene fixture not served at ${BASE_URL}`); });

  test("layers follow scroll forwards and backwards", async ({ page }) => {
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await scrollScene(page, 0);
    const start = await left(page);
    await scrollScene(page, 0.25);
    const quarter = await left(page);
    await scrollScene(page, 0.45);
    const later = await left(page);
    await scrollScene(page, 0.25);
    expect(start).toBeLessThan(quarter);
    expect(quarter).toBeLessThan(later);
    expect(await left(page)).toBeCloseTo(quarter, 0); // reversible
  });

  test("reduced motion shows the final composition and a working link", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await expect.poll(() => left(page)).toBe(90);
    const link = page.getByRole("link", { name: "Music" });
    await expect(link).toHaveAttribute("href", "/create/demo/scene-fixture/music");
    expect(await page.locator(".kscene").first().evaluate((el) => (el as HTMLElement).style.height)).toBe("");
  });
});

for (const width of [390, 768, 1440]) {
  test("Studio product lineup at " + width, async ({ browser }) => {
    const page = await browser.newPage({ viewport: { width, height: 844 }, hasTouch: true });
    try {
      const texture = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEElEQVQImWO4XawGRwzEcQBoIhdBiMfZtAAAAABJRU5ErkJggg==", "base64");
      await page.route("https://models.example.test/*.glb", route => {
        const neck = route.request().url().includes("berry") ? 95 : 55;
        return route.fulfill({
          body: Buffer.from(productGlb({ ...defaults, neck }, texture)),
          headers: { "access-control-allow-origin": "*" },
          contentType: "model/gltf-binary",
        });
      });
      await page.goto(FIXTURE);
      const lineup = page.getByRole("region", { name: "Product lineup" });
      const models = lineup.locator('[data-model-ready="true"]');
      await expect(models).toHaveCount(0);
      await lineup.scrollIntoViewIfNeeded();
      await expect(models).toHaveCount(3, { timeout: 15000 });
      await expect(lineup.getByRole("slider")).toHaveCount(1);
      await lineup.getByRole("button", { name: "Show Berry" }).tap();
      await expect(lineup.getByRole("heading", { name: "Berry" })).toBeVisible();
      await expect(models).toHaveCount(3);
      await lineup.getByRole("slider").press("ArrowRight");
      await expect(lineup.getByRole("slider")).toHaveAttribute("aria-valuenow", "9");
      await page.emulateMedia({ reducedMotion: "reduce" });
      await expect(models).toHaveCount(1);
      await lineup.getByRole("button", { name: "Previous scene" }).press("Enter");
      await expect(lineup.getByRole("heading", { name: "Citrus" })).toBeVisible();
    } finally {
      await page.close();
    }
  });
}
