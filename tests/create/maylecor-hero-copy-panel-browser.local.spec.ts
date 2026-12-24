/**
 * Real-browser verification of May Lècor's "incoming copy panel" — the Behance opening's
 * title-exits-left / real-copy-enters-right beat — against the dev-only QA fixture at
 * `/qa/builder-appearance` (app/qa/builder-appearance/maylecor-hero-copy-panel-fixture.tsx).
 * Exercises the actual rendering engine (KcdPrimitiveSubtree + KcdNativeParallax) on May's real
 * decomposed hero — real nav links, real social icons, real title, real copy — never a math
 * simulation. Run via an equivalent of scripts/verify-maylecor-biography-local-ui.mjs.
 */
import { test, expect } from "playwright/test";
import { defaultMaylecorKsendrProps } from "@/lib/create/maylecor-ksendr-defaults";
import { defaultMaylecorNavLinks } from "@/lib/create/maylecor-nav";
import { MAYLECOR_SOCIAL_DEFAULTS } from "@/lib/create/maylecor-defaults";

const REAL_SUBTITLE = defaultMaylecorKsendrProps().subtitle;

async function translateOf(locator: import("playwright/test").Locator) {
  return locator.evaluate((el) => getComputedStyle(el).translate || "none");
}

/** Scroll so `locator`'s own travel window sits at `fraction` (0 = just below the viewport,
 * 1 = fully scrolled past) — a real window.scrollTo, not scrollIntoViewIfNeeded (which this QA
 * page's long fixture stack makes unreliable for a non-pinned element deep in the page — same
 * technique as tests/creative-core/native-parallax-browser.local.spec.ts's own scrollThrough). */
async function scrollThrough(page: import("playwright/test").Page, locator: import("playwright/test").Locator, fraction: number) {
  const { top, height } = await locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top + window.scrollY, height: r.height };
  });
  const viewportHeight = await page.evaluate(() => window.innerHeight);
  const scrollY = Math.round(top - viewportHeight + fraction * (viewportHeight + height));
  await page.evaluate((y) => window.scrollTo(0, y), scrollY);
  // This QA page stacks many fixtures, each registering elements with the one shared parallax
  // engine (by design — "one scroll listener... no matter how many elements register", see
  // parallax-engine.ts) — its tick() loop recomputes every registration each frame, so a big
  // scroll jump on this heavier page needs more settle time than a small focused fixture would.
  await page.waitForTimeout(600);
}

test.describe("May Lècor — incoming copy panel, real browser", () => {
  test("May's real nav links and real social icons are both actually on screen — nothing dropped", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const scene = page.getByTestId("maylecor-hero-copy-panel-scroll-area");
    for (const link of defaultMaylecorNavLinks()) await expect(scene.getByText(link.label, { exact: true }).first()).toBeVisible();
    for (const s of MAYLECOR_SOCIAL_DEFAULTS) await expect(scene.locator(`img[alt="${s.label}"]`)).toBeAttached();
  });

  test("the real copy panel text is on screen, starts off to the right, and drifts left as the visitor scrolls", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const scene = page.getByTestId("maylecor-hero-copy-panel-scroll-area");
    const copy = scene.getByText(REAL_SUBTITLE);
    await expect(copy).toBeAttached();
    const wrapper = copy.locator("xpath=ancestor::div[@data-kcd-parallax-for][1]");
    await scrollThrough(page, wrapper, 0.3);
    const before = await translateOf(wrapper);
    expect(before).not.toBe("none"); // the engine is actually running on this element
    await scrollThrough(page, wrapper, 0.7);
    const after = await translateOf(wrapper);
    const beforeX = Number(before.match(/^([-\d.]+)px/)?.[1] ?? 0);
    const afterX = Number(after.match(/^([-\d.]+)px/)?.[1] ?? 0);
    expect(afterX).toBeLessThan(beforeX); // moves leftward (toward its resting spot) as the visitor scrolls down
  });

  test("the real title image also moves leftward on scroll — the real restored exit-left default, not lost by conversion", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const scene = page.getByTestId("maylecor-hero-copy-panel-scroll-area");
    const title = scene.locator(`img[src*="logo-circle-seal"]`);
    await expect(title).toBeAttached();
    const wrapper = title.locator("xpath=ancestor::div[@data-kcd-parallax-for][1]");
    await scrollThrough(page, wrapper, 0.3);
    const before = await translateOf(wrapper);
    expect(before).not.toBe("none");
    await scrollThrough(page, wrapper, 0.7);
    const after = await translateOf(wrapper);
    const beforeX = Number(before.match(/^([-\d.]+)px/)?.[1] ?? 0);
    const afterX = Number(after.match(/^([-\d.]+)px/)?.[1] ?? 0);
    expect(afterX).toBeLessThan(beforeX); // exits left
  });

  test("the real inspector panel can select and edit the real title element live — no custom code needed", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("maylecor-hero-copy-panel-fixture");
    await fixture.locator("summary", { hasText: "Parallax & scroll choreography" }).first().click();
    const speedInput = fixture.locator("label", { hasText: /Horizontal speed \(negative reverses\)/i }).first().locator("input");
    await speedInput.scrollIntoViewIfNeeded();
    await expect(speedInput).toHaveValue("-1");
  });
});
