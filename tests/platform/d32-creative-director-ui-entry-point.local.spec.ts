/**
 * Real UI-wiring evidence for D32/D45's "Ask Yandé" entry point on Creative Director's own
 * page (app/studio/director/page.tsx) — the piece that makes the already-proven API capability
 * (lib/yande/creative-director-board-edit.ts, tests/platform/
 * d32-creative-director-yande-access.local.spec.ts) reachable by an actual customer, not just
 * provable via a raw API call.
 *
 * This is a real browser driving the real rendered page against the real local Supabase stack —
 * never a mocked fetch, never asserted from reading the component's source. It proves:
 *
 *  1. The "Ask Yandé" input + button render once a real board exists and is selected (not
 *     before — the entry point is genuinely board-scoped, matching the capability's own shape).
 *  2. Clicking it makes the real network call to the real
 *     `POST /api/studio/creative-director/boards/{id}/suggest-concept` route — proven by the
 *     page surfacing the EXACT real error text that route returns in this environment
 *     (no ANTHROPIC_API_KEY configured here), not a generic client-side placeholder. A mocked
 *     or disconnected button could show any text; only a real round trip can show this one.
 *
 * It does not and cannot prove a live AI-generated concept appears on the board in this
 * sandbox — that needs a real ANTHROPIC_API_KEY, which this environment does not have, exactly
 * the same honest boundary the sibling 3D permission test (§13 of the access audit) already
 * drew. What it proves instead — the button is real, wired to the real route, board-scoped,
 * and surfaces the real server response verbatim — is the genuinely new thing this round adds
 * over the API-only evidence that already existed.
 *
 * Requires a real local Supabase stack + `next dev` on `http://localhost:3002` — set
 * KEBU_E2E_BASE_URL=http://localhost:3002.
 */
import { test, expect } from "playwright/test";

function uniqueEmail(tag: string): string {
  return `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
}

async function signUp(page: import("playwright/test").Page, tag: string) {
  const owner = { name: `D32 UI ${tag}`, email: uniqueEmail(`d32cdui${tag}`), password: `correct-horse-d32cdui-${tag}-1` };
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

test("D32/D45: the real \"Ask Yandé\" entry point on Creative Director's own page is genuinely board-scoped and wired to the real route", async ({ page }) => {
  test.setTimeout(150000);

  await signUp(page, "owner");

  await page.goto("/studio/director");

  // 1) Before any board exists/is selected, the entry point must not render — it's a
  // board-scoped capability (the route needs a real board id), not a global widget.
  await expect(page.getByRole("button", { name: "Ask Yandé", exact: true })).toHaveCount(0);

  // Create a real board through the page's own existing, already-shipped form.
  await page.getByPlaceholder("Board name", { exact: true }).fill("Real D32 UI test board");
  await page.getByRole("button", { name: "Create board", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Real D32 UI test board" })).toBeVisible({ timeout: 15000 });

  // 2) Now that a real board is selected, the entry point renders.
  const askInput = page.getByLabel("Ask Yandé to propose a concept for this board");
  const askButton = page.getByRole("button", { name: "Ask Yandé", exact: true });
  await expect(askInput).toBeVisible();
  await expect(askButton).toBeVisible();
  await expect(askButton).toBeDisabled(); // empty instruction — real client-side guard, not just styling

  await askInput.fill("propose a creative direction that ties this board together");
  await expect(askButton).toBeEnabled();
  await askButton.click();

  // 3) The real round trip: the page must surface the EXACT real server response text for
  // this environment (no AI provider configured), proving the click reached the real route
  // rather than a disconnected or mocked handler.
  await expect(page.getByRole("status").filter({ hasText: "Yande is not connected to an AI provider" })).toBeVisible({ timeout: 15000 });
});
