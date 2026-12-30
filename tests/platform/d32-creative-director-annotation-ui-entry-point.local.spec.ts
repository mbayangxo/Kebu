/**
 * Real UI-wiring evidence for D32/D45's "Annotate with Yandé" entry point on Creative
 * Director's own page (app/studio/director/page.tsx) — the second board-item-kind entry point,
 * following the exact pattern already proven for `concept` in
 * tests/platform/d32-creative-director-ui-entry-point.local.spec.ts, closing the full loop on
 * `creative_director_annotation` rather than leaving it API-only (lib/yande/
 * creative-director-board-edit.ts, tests/platform/
 * d32-creative-director-annotation-access.local.spec.ts).
 *
 * A real browser driving the real rendered page against the real local Supabase stack — never
 * a mocked fetch. It proves:
 *
 *  1. The "Annotate with Yandé" input + button do NOT render on a board with zero items (the
 *     route itself requires a real item to annotate — matching that real constraint, not a
 *     cosmetic choice).
 *  2. Once a real item exists on the board, the entry point renders, is disabled until typed,
 *     and clicking it reaches the real
 *     `POST /api/studio/creative-director/boards/{id}/suggest-annotation` route — proven by
 *     the page surfacing the exact real error text that route returns in this environment (no
 *     ANTHROPIC_API_KEY configured here), the same honest boundary every sibling test in this
 *     session has drawn rather than faking a live AI response.
 *
 * Requires a real local Supabase stack + `next dev` on `http://localhost:3002` — set
 * KEBU_E2E_BASE_URL=http://localhost:3002.
 */
import { test, expect } from "playwright/test";

function uniqueEmail(tag: string): string {
  return `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
}

async function signUp(page: import("playwright/test").Page, tag: string) {
  const owner = { name: `D32 Ann UI ${tag}`, email: uniqueEmail(`d32cdannui${tag}`), password: `correct-horse-d32cdannui-${tag}-1` };
  await page.goto("/signup");
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: /I'm African/ }).click();
  const cb = page.getByRole("button", { name: "Continue →", exact: true });
  await expect(cb).toBeEnabled({ timeout: 5000 });
  await cb.click();
  await page.getByPlaceholder("Your name", { exact: true }).fill(owner.name);
  await page.getByPlaceholder("you@example.com", { exact: true }).fill(owner.email);
  await page.getByPlaceholder("At least 8 characters", { exact: true }).fill(owner.password);
  await page.getByPlaceholder("Type the same password again", { exact: true }).fill(owner.password);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByText("Thanks for creating your account", { exact: true })).toBeVisible({ timeout: 20000 });
  return owner;
}

test("D32/D45: \"Annotate with Yandé\" requires a real existing item and is genuinely wired to the real route", async ({ page }) => {
  test.setTimeout(150000);

  await signUp(page, "owner");
  await page.goto("/studio/director");

  await page.getByPlaceholder("Board name", { exact: true }).fill("Real D32 annotation UI test board");
  await page.getByRole("button", { name: "Create board", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Real D32 annotation UI test board" })).toBeVisible({ timeout: 15000 });

  // 1) No real items yet — the entry point must not render (the route requires a real item).
  await expect(page.getByRole("button", { name: "Annotate with Yandé", exact: true })).toHaveCount(0);

  // Add one real item through the page's own existing, already-shipped "Add to board" form.
  await page.getByLabel("Description", { exact: true }).fill("Seed note for the annotation UI test.");
  await page.getByRole("button", { name: "Add to board", exact: true }).click();
  await expect(page.getByText("Seed note for the annotation UI test.")).toBeVisible({ timeout: 15000 });

  // 2) Now that a real item exists, the entry point renders.
  const annotateInput = page.getByLabel("Ask Yandé to annotate an existing item on this board");
  const annotateButton = page.getByRole("button", { name: "Annotate with Yandé", exact: true });
  await expect(annotateInput).toBeVisible();
  await expect(annotateButton).toBeVisible();
  await expect(annotateButton).toBeDisabled();

  await annotateInput.fill("point out anything that clashes on this board");
  await expect(annotateButton).toBeEnabled();
  await annotateButton.click();

  // 3) The real round trip: the page must surface the EXACT real server response text for this
  // environment, proving the click reached the real route rather than a disconnected handler.
  await expect(page.getByRole("status").filter({ hasText: "Yande is not connected to an AI provider" })).toBeVisible({ timeout: 15000 });
});
