/**
 * Real-browser verification of the generalized click-action capability (item 6) against the
 * permanent dev-only QA fixture app/qa/builder-appearance/interaction-action-fixture.tsx.
 * Exercises the real `KcdNativeInteractionAction` click handler and the real DOM toggle — never
 * a math simulation. Run via scripts/verify-parallax-local-ui.mjs (which runs every
 * `*-browser.local.spec.ts`).
 */
import { test, expect } from "playwright/test";

test("clicking the trigger element really toggles the target element's visibility", async ({ page }) => {
  await page.goto("/qa/builder-appearance");
  const fixture = page.getByTestId("interaction-action-fixture");
  const trigger = fixture.locator("[data-kcd-interaction-action-for]");
  const target = fixture.locator('[data-kcd-node-id="eeeeeeee-0000-4000-8000-000000000003"]');
  await expect(trigger).toBeVisible();
  await expect(target).toBeVisible();
  await trigger.click();
  await expect(target).toBeHidden();
  await trigger.click();
  await expect(target).toBeVisible();
});
