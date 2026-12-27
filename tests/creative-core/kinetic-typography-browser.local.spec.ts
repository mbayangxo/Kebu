/**
 * Real-browser verification of kinetic typography (item 8), generalized to any eligible text
 * primitive, against the permanent dev-only QA fixture
 * app/qa/builder-appearance/kinetic-text-fixture.tsx. Exercises the real
 * `KcdKineticText`/`splitTitle` split and the real staggered Web Animations API entrance — never
 * a math simulation. Run via scripts/verify-parallax-local-ui.mjs (which runs every
 * `*-browser.local.spec.ts`).
 */
import { test, expect } from "playwright/test";

test("kinetic typography splits text into real, individually animated letter spans", async ({ page }) => {
  await page.goto("/qa/builder-appearance");
  const fixture = page.getByTestId("kinetic-text-fixture");
  const host = fixture.locator("[data-kcd-kinetic-for]");
  await expect(host).toBeVisible();
  const units = host.locator("[data-kcd-kinetic-unit]");
  // "Kinetic letters" has 15 characters including the space.
  expect(await units.count()).toBe(15);
  // Letters actually render the right text back out, in order — a real split, not a guess.
  const joined = await units.evaluateAll((els) => els.map((e) => e.textContent).join(""));
  expect(joined.replace(/\u00A0/g, " ")).toBe("Kinetic letters");
  // The staggered, load-triggered entrance really plays: poll until every span ends up fully
  // opaque, rather than a fixed sleep — this shared QA page now carries many real fixtures at
  // once, so how long any one of them takes to actually start its entrance after mount varies
  // with total page load, not with whether the stagger itself finishes correctly.
  await expect
    .poll(
      async () => {
        const opacities = await units.evaluateAll((els) => els.map((e) => getComputedStyle(e).opacity));
        return opacities.every((o) => Number(o) === 1);
      },
      { timeout: 15_000, message: "not every kinetic letter span reached full opacity" },
    )
    .toBe(true);
});
