/**
 * Real permission-enforcement evidence for D32/D45's first board-CREATION capability — the
 * Creative Director concept-suggestion route
 * (app/api/studio/creative-director/boards/[id]/suggest-concept/route.ts) and the shared
 * creative-tool interface's `authorize` hook, now generalized to a resource-scoped `resourceId`
 * (not just a project — a board this time) and reused for the second time after 3D. Not a unit
 * test with a mocked permission check — two real, independent accounts against the real local
 * Supabase stack (real GoTrue Auth, real Postgres), proving:
 *
 *  1. The real board owner gets PAST the authorization gate (confirmed by reaching the 503
 *     "Yande is not connected to an AI provider" this sandbox has no ANTHROPIC_API_KEY to get
 *     past — not a 404, which would mean authorization itself wrongly rejected the real owner).
 *  2. A fully independent second account, its own fresh signup and browser context, calling the
 *     exact same route against account A's real board, is genuinely rejected:
 *     `404 {"error":"Board not found."}` — the real `authorize()` hook (and the route's own
 *     independent check) actually enforcing ownership against real Postgres, not asserted from
 *     reading the code.
 *
 * Requires a real local Supabase stack + `next dev` on `http://localhost:3002` (this worktree's
 * dev server) — set KEBU_E2E_BASE_URL=http://localhost:3002.
 */
import { test, expect } from "playwright/test";

function uniqueEmail(tag: string): string {
  return `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
}

async function signUp(page: import("playwright/test").Page, tag: string) {
  const owner = { name: `D32 ${tag}`, email: uniqueEmail(`d32cd${tag}`), password: `correct-horse-d32cd-${tag}-1` };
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

test("D32/D45: the real board owner gets past authorization; a real second account is genuinely rejected", async ({ browser }) => {
  test.setTimeout(150000);

  const ownerContext = await browser.newContext();
  const ownerPage = await ownerContext.newPage();
  await signUp(ownerPage, "owner");

  // Create a real board via the real, already-shipped POST /boards route.
  const createResponse = await ownerPage.request.post("/api/studio/creative-director/boards", {
    data: { title: "Real D32 test board", items: [{ kind: "note", text: "Seed note for the permission test." }] },
  });
  expect(createResponse.status()).toBe(201);
  const boardId = (await createResponse.json()).board.id as string;
  expect(boardId).toBeTruthy();

  // 1) The real owner's own request reaches the AI-provider-configured check — i.e. it got PAST
  // real board-access authorization.
  const ownerResponse = await ownerPage.request.post(`/api/studio/creative-director/boards/${boardId}/suggest-concept`, {
    data: { instruction: "propose a creative direction for this board" },
  });
  const ownerBody = await ownerResponse.json();
  expect(ownerResponse.status()).toBe(503);
  expect(ownerBody.error).toMatch(/not connected to an AI provider/i);
  await ownerContext.close();

  // 2) A fully independent second account, its own fresh signup, its own fresh browser context
  // (no shared cookies/storage with account A at all), calling the EXACT same route against
  // account A's real board.
  const strangerContext = await browser.newContext();
  const strangerPage = await strangerContext.newPage();
  await signUp(strangerPage, "stranger");

  const strangerResponse = await strangerPage.request.post(`/api/studio/creative-director/boards/${boardId}/suggest-concept`, {
    data: { instruction: "propose a creative direction for this board" },
  });
  expect(strangerResponse.status()).toBe(404);
  const strangerBody = await strangerResponse.json();
  expect(strangerBody.error).toBe("Board not found.");
  await strangerContext.close();
});
