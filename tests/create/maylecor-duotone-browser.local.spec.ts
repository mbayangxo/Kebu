/**
 * Real-browser pixel-level verification of the duotone photo-grading capability (Stage A item
 * 4, docs/KEBU_DEFERRED_ITEMS_LEDGER.md D72/D74/D80/D81) against the real
 * LegallyBlondeHeroLayout renderer — app/qa/builder-appearance/maylecor-duotone-fixture.tsx.
 *
 * Proves the effect is genuinely applied to the pixels a visitor would see (not merely present
 * as an unused filter attribute):
 *   1. the same real photo rendered with duotone on vs off produces meaningfully different
 *      average pixel colors,
 *   2. a shadow:#000000 / highlight:#ffffff / intensity:100 configuration desaturates the photo
 *      to near-zero saturation — the strongest possible proof this is a real luminance-based
 *      duotone map, not a color tint/overlay (a tint would still show the photo's own hues).
 */
import { test, expect, type Locator } from "playwright/test";

type RGB = { r: number; g: number; b: number };

async function averageRgb(locator: Locator): Promise<RGB> {
  return locator.evaluate((img: HTMLImageElement) => {
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.filter = getComputedStyle(img).filter;
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < data.length; i += 4) {
      const alpha = data[i + 3]!;
      if (alpha < 16) continue; // skip the cutout's transparent background
      r += data[i]!; g += data[i + 1]!; b += data[i + 2]!; n++;
    }
    return { r: r / n, g: g / n, b: b / n };
  });
}

function maxSaturation({ r, g, b }: RGB): number {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  return max === 0 ? 0 : (max - min) / max;
}

test.describe("May Lècor — duotone photo grading, real browser pixel check", () => {
  test("duotone-on genuinely shifts the average pixel color versus the same photo with duotone off", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("maylecor-duotone-fixture");
    await expect(fixture).toBeVisible();
    const off = fixture.locator('img[alt="May Lècor"]').nth(0);
    const warm = fixture.locator('img[alt="May Lècor"]').nth(1);
    await off.scrollIntoViewIfNeeded();
    const offRgb = await averageRgb(off);
    const warmRgb = await averageRgb(warm);
    const delta = Math.abs(offRgb.r - warmRgb.r) + Math.abs(offRgb.g - warmRgb.g) + Math.abs(offRgb.b - warmRgb.b);
    expect(delta, `expected a real visible color shift, got off=${JSON.stringify(offRgb)} warm=${JSON.stringify(warmRgb)}`).toBeGreaterThan(20);
  });

  test("a black/white duotone at full intensity desaturates the photo to near-zero saturation", async ({ page }) => {
    await page.goto("/qa/builder-appearance");
    const fixture = page.getByTestId("maylecor-duotone-fixture");
    const grayscaleCheck = fixture.locator('img[alt="May Lècor"]').nth(2);
    await grayscaleCheck.scrollIntoViewIfNeeded();
    const rgb = await averageRgb(grayscaleCheck);
    const saturation = maxSaturation(rgb);
    expect(saturation, `expected near-zero saturation for a black/white duotone, got ${JSON.stringify(rgb)} (saturation ${saturation})`).toBeLessThan(0.06);
  });
});
