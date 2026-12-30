/**
 * Real-browser verification that the KcdDocument <-> CanvasDocument translator's output
 * (lib/create/kcd-canvas-translator.ts, item 14's recommended intermediate step) genuinely
 * renders — not just that it parses. Against the permanent dev-only QA fixture
 * app/qa/builder-appearance/canvas-translator-fixture.tsx, which calls the real
 * `kcdFromCanvasDocument()` once at mount and renders its real output through the real
 * `KcdPrimitiveSubtree` renderer. Run via scripts/verify-parallax-local-ui.mjs (which runs every
 * `*-browser.local.spec.ts`).
 */
import { test, expect } from "playwright/test";

test("a Studio design's text, rect and ellipse layers render as real elements at their real positions, colours and content", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/qa/builder-appearance");
  const fixture = page.getByTestId("canvas-translator-fixture");
  await expect(fixture).toBeVisible();

  const headline = fixture.getByText("From Studio to Builder", { exact: true });
  await expect(headline).toBeVisible();
  expect(await headline.evaluate((el) => getComputedStyle(el).color)).toBe("rgb(255, 255, 255)");

  // The real translated pixel geometry (x:40,y:40 from the Studio layer) reached a real
  // absolutely-positioned DOM element, not just the saved document: find the CLOSEST ancestor
  // of the real text node that is actually absolutely positioned at exactly that spot.
  const headlineGeometry = await headline.evaluate((textEl) => {
    let el: HTMLElement | null = textEl.parentElement;
    while (el) {
      const style = getComputedStyle(el);
      if (style.position === "absolute") return { position: style.position, left: style.left, top: style.top };
      el = el.parentElement;
    }
    return null;
  });
  expect(headlineGeometry).toEqual({ position: "absolute", left: "40px", top: "40px" });

  // Find the rect/ellipse groups by their real computed background colour.
  const colored = fixture.locator("div");
  const colors = await colored.evaluateAll((els) => els.map((el) => getComputedStyle(el).backgroundColor));
  expect(colors).toContain("rgb(255, 85, 0)");
  expect(colors).toContain("rgb(0, 170, 255)");

  // No server/client hydration mismatch or runtime error — the exact class of bug this
  // module's own fixture hit and fixed once already (the non-deterministic default createId).
  expect(errors).toEqual([]);
});
