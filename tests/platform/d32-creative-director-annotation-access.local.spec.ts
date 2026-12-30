/**
 * Real permission-enforcement evidence for D32/D45's second board-item-kind Yandé capability —
 * `creative_director_annotation`
 * (app/api/studio/creative-director/boards/[id]/suggest-annotation/route.ts). Same shape of
 * proof as the sibling concept-suggestion test
 * (tests/platform/d32-creative-director-yande-access.local.spec.ts), reusing the exact same
 * `authorizeCreativeDirectorBoardEdit` — this test exists to confirm that reuse actually holds
 * for a second, independently-registered capability on the same board, not just asserted from
 * reading the registry.
 *
 * Requires a real local Supabase stack + `next dev` on `http://localhost:3002` — set
 * KEBU_E2E_BASE_URL=http://localhost:3002.
 */
import { test, expect } from "playwright/test";

function uniqueEmail(tag: string): string {
  return `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
}

async function signUp(page: import("playwright/test").Page, tag: string) {
  const owner = { name: `D32 ${tag}`, email: uniqueEmail(`d32cdann${tag}`), password: `correct-horse-d32cdann-${tag}-1` };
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

test("D32/D45: the real board owner gets past authorization for annotation too; a real second account is genuinely rejected", async ({ browser }) => {
  test.setTimeout(150000);

  const ownerContext = await browser.newContext();
  const ownerPage = await ownerContext.newPage();
  await signUp(ownerPage, "owner");

  // Create a real board with at least one real item to annotate (the route itself requires one).
  const createResponse = await ownerPage.request.post("/api/studio/creative-director/boards", {
    data: { title: "Real D32 annotation test board", items: [{ kind: "note", text: "Seed note for the annotation permission test." }] },
  });
  expect(createResponse.status()).toBe(201);
  const boardId = (await createResponse.json()).board.id as string;
  expect(boardId).toBeTruthy();

  // 1) The real owner's own request reaches the AI-provider-configured check — i.e. it got PAST
  // real board-access authorization, reusing authorizeCreativeDirectorBoardEdit for a second,
  // independently-registered capability on the same board.
  const ownerResponse = await ownerPage.request.post(`/api/studio/creative-director/boards/${boardId}/suggest-annotation`, {
    data: { instruction: "point out anything that clashes on this board" },
  });
  const ownerBody = await ownerResponse.json();
  expect(ownerResponse.status()).toBe(503);
  expect(ownerBody.error).toMatch(/not connected to an AI provider/i);
  await ownerContext.close();

  // 2) A fully independent second account, its own fresh signup, its own fresh browser context,
  // calling the EXACT same route against account A's real board.
  const strangerContext = await browser.newContext();
  const strangerPage = await strangerContext.newPage();
  await signUp(strangerPage, "stranger");

  const strangerResponse = await strangerPage.request.post(`/api/studio/creative-director/boards/${boardId}/suggest-annotation`, {
    data: { instruction: "point out anything that clashes on this board" },
  });
  expect(strangerResponse.status()).toBe(404);
  const strangerBody = await strangerResponse.json();
  expect(strangerBody.error).toBe("Board not found.");
  await strangerContext.close();
});
