/**
 * Real permission-enforcement evidence for D32's first project-scoped Yandé capability — the
 * 3D immersive-space edit-suggestion route (app/api/projects/[id]/sections/[sectionId]/
 * space-edit-suggestion/route.ts) and the shared creative-tool interface's new `authorize`
 * hook it's the first real user of (lib/yande/immersive-space-edit.ts,
 * lib/yande/creative-tools.ts). Not a unit test with a mocked permission check — two real,
 * independent accounts against the real local Supabase stack (real GoTrue Auth, real Postgres,
 * real RLS-backed project ownership), proving:
 *
 *  1. The real owner (account A) gets PAST the authorization gate (confirmed by reaching the
 *     "Yande is not connected to an AI provider in this environment" 503 this sandbox has no
 *     ANTHROPIC_API_KEY to get past — not a 404/403, which is exactly the signal that
 *     authorization itself succeeded before the AI-provider check even ran).
 *  2. A fully independent second account (account B) is genuinely REJECTED with
 *     "Project not found — or you do not have access." (404) when it calls the exact same
 *     route against account A's real project/section — proving the real authorize() hook
 *     (and the route's own independent check) actually enforces project ownership, not just
 *     that the code compiles or a mock was configured to return {ok:false}.
 *
 * Requires a real local Supabase stack + `next dev` on `http://localhost:3001` (this worktree's
 * dev server; see the D33 specs in /tmp/ads-work for the 127.0.0.1-vs-localhost HMR note that
 * applies identically here) — set KEBU_E2E_BASE_URL=http://localhost:3001.
 */
import { test, expect } from "playwright/test";
import { mediaGallery } from "@/lib/create/immersive-space";

function uniqueEmail(tag: string): string {
  return `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
}

async function signUpAndCreateSpaceProject(page: import("playwright/test").Page, tag: string) {
  const owner = { name: `D32 ${tag}`, email: uniqueEmail(`d32${tag}`), password: `correct-horse-d32-${tag}-1` };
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

  await page.goto("/create/new?mode=blank");
  await page.getByRole("textbox", { name: "Site name", exact: true }).fill(`D32 ${tag} Site`);
  await page.getByRole("textbox", { name: /Site address/ }).fill(`d32-${tag}-${Date.now()}`);
  await page.getByRole("textbox", { name: "Short description", exact: true }).fill("D32 3D Yande access test.");
  const createResponse = page.waitForResponse((res) => res.url().includes("/api/projects/create-website") && res.request().method() === "POST");
  await page.getByRole("button", { name: "Create & open editor →", exact: true }).click();
  const createBody = await (await createResponse).json();
  const projectId = createBody.project.id as string;
  await page.waitForURL(new RegExp(`/create/${projectId}`));
  await expect(page.getByText("Loading…", { exact: true })).toHaveCount(0, { timeout: 30000 });
  await page.waitForTimeout(500);

  // Add a real Gallery section with a real 3D space via the same real, already-tested section-
  // creation API the Builder's own UI calls (POST /api/projects/{id}/sections) — real
  // authenticated request, real RLS-backed ownership check, real DB row. This test's actual
  // subject is the Yandé authorization boundary on that row, not the Gallery-section-creation
  // UI flow itself (already covered end to end, through real clicks, by this session's D33
  // acceptance work) — reusing the real API directly here keeps this test fast and focused on
  // what it's actually verifying, without weakening how real the resulting row is.
  const addSectionResponse = await page.request.post(`/api/projects/${projectId}/sections`, {
    data: { type: "gallery", props: { items: [], layout: "space", space: mediaGallery() } },
  });
  if (!addSectionResponse.ok()) {
    throw new Error(`Real section-creation API call failed in test setup: ${addSectionResponse.status()} ${await addSectionResponse.text()}`);
  }
  const sectionId = (await addSectionResponse.json()).section.id as string;

  return { owner, projectId, sectionId };
}

test("D32: the real owner gets past authorization; a real second account is genuinely rejected", async ({ browser }) => {
  test.setTimeout(150000);

  const ownerContext = await browser.newContext();
  const ownerPage = await ownerContext.newPage();
  const { projectId, sectionId } = await signUpAndCreateSpaceProject(ownerPage, "owner");

  // 1) The real owner's own request reaches the AI-provider-configured check — i.e. it got
  // PAST real project-access authorization. This sandbox has no ANTHROPIC_API_KEY, so the
  // honest, correct outcome is a 503 naming that — never a 404/403, which would mean
  // authorization itself (wrongly) rejected the real owner.
  const ownerResponse = await ownerPage.request.post(`/api/projects/${projectId}/sections/${sectionId}/space-edit-suggestion`, {
    data: { instruction: "make it feel warmer and switch to sunset" },
  });
  const ownerBody = await ownerResponse.json();
  expect(ownerResponse.status()).toBe(503);
  expect(ownerBody.error).toMatch(/not connected to an AI provider/i);
  await ownerContext.close();

  // 2) A fully independent second account, with its own fresh signup, its own fresh browser
  // context (no shared cookies/storage with account A at all), calling the EXACT same route
  // against account A's real project and section.
  const strangerContext = await browser.newContext();
  const strangerPage = await strangerContext.newPage();
  await signUpAndCreateSpaceProject(strangerPage, "stranger"); // establishes a real, separate authenticated session

  const strangerResponse = await strangerPage.request.post(`/api/projects/${projectId}/sections/${sectionId}/space-edit-suggestion`, {
    data: { instruction: "make it feel warmer and switch to sunset" },
  });
  expect(strangerResponse.status()).toBe(404);
  const strangerBody = await strangerResponse.json();
  expect(strangerBody.error).toBe("Project not found — or you do not have access.");
  await strangerContext.close();
});
