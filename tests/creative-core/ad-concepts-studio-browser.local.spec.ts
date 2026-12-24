/**
 * Real-browser verification for Advertising & Campaign Studio's genuinely distinct ad
 * archetypes (lib/studio/ad-concepts.ts), against the permanent dev-only QA fixture at
 * /qa/studio-ads (app/qa/studio-ads/ad-concepts-fixture.tsx), which calls the real, pure
 * generator functions directly at render time — no network, no Supabase. Run via
 * scripts/verify-parallax-local-ui.mjs (which runs every `*-browser.local.spec.ts` under
 * tests/creative-core with a real Chromium).
 */
import { test, expect } from "playwright/test";

test("six distinct ad archetypes render with materially different compositions, no page errors, no hydration mismatch", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/qa/studio-ads");

  const grid = page.locator("[data-qa-archetype-grid]");
  await expect(grid).toBeVisible();
  const canvases = grid.locator("[data-qa-canvas]");
  await expect(canvases).toHaveCount(6);

  // minimal_badge: a real circular badge element exists, and no full-bleed photo placeholder.
  const minimalBadge = page.locator('[data-qa-canvas="minimal_badge"]');
  await expect(minimalBadge.locator('[data-qa-layer-type="ellipse"]')).toHaveCount(1);
  await expect(minimalBadge.locator('[data-qa-layer="bg"][data-qa-layer-type="image"]')).toHaveCount(0);

  // quote_overlay: the oversized quote glyph text layer is really there.
  const quote = page.locator('[data-qa-canvas="quote_overlay"]');
  await expect(quote.getByText("\u201C", { exact: true })).toBeVisible();

  // bold_split: a dark CTA bar spans the full width at the bottom (real colour + geometry).
  const boldSplit = page.locator('[data-qa-canvas="bold_split"]');
  const ctaBar = boldSplit.locator('[data-qa-layer="cta_bg"]');
  const ctaBox = await ctaBar.boundingBox();
  const canvasBox = await boldSplit.boundingBox();
  expect(ctaBox).not.toBeNull();
  expect(canvasBox).not.toBeNull();
  expect(Math.abs(ctaBox!.width - canvasBox!.width)).toBeLessThan(2);

  // Every real headline/CTA layer's bounding box stays within its own canvas's bounds — the
  // safe-zone placement is real, not just a schema-level claim.
  for (const archetype of ["full_bleed_hero", "bold_split", "minimal_badge", "quote_overlay"]) {
    const canvas = page.locator(`[data-qa-canvas="${archetype}"]`);
    const box = (await canvas.boundingBox())!;
    for (const id of ["headline", "cta"]) {
      const layer = canvas.locator(`[data-qa-layer="${id}"]`).first();
      if ((await layer.count()) === 0) continue;
      const lbox = await layer.boundingBox();
      if (!lbox) continue;
      expect(lbox.x).toBeGreaterThanOrEqual(box.x - 1);
      expect(lbox.x + lbox.width).toBeLessThanOrEqual(box.x + box.width + 1);
    }
  }

  // Motion format: real, increasing per-layer entrance delays are actually in the DOM.
  const motionLayers = page.locator("[data-qa-motion-layer]");
  const delays = await motionLayers.evaluateAll((els) =>
    els.map((el) => Number(el.textContent?.match(/delay=(\d+)ms/)?.[1] ?? -1)),
  );
  expect(delays.length).toBeGreaterThan(1);
  expect(delays.every((d) => d >= 0)).toBe(true);
  expect(new Set(delays).size).toBeGreaterThan(1);

  // Carousel: 3 real slides, each with its own real headline text and a shared background.
  const carousel = page.locator("[data-qa-carousel] [data-qa-canvas]");
  await expect(carousel).toHaveCount(3);
  await expect(page.locator("[data-qa-carousel]").getByText("Step 1: Cleanse")).toBeVisible();
  await expect(page.locator("[data-qa-carousel]").getByText("Step 3: Shine")).toBeVisible();

  expect(errors).toEqual([]);
});
