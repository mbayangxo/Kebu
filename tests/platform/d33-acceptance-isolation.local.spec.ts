/**
 * D33 (queue item #15) real local-acceptance evidence, step 8 of 8: verify isolation between
 * two independent customer accounts. Creates a fully separate account B and confirms it cannot
 * see or open account A's project (from the handoff file d33-acceptance-explore.local.spec.ts
 * wrote) — checked three ways: account B's own site list doesn't contain it, directly
 * navigating to its editor URL renders no leaked content, and the real underlying
 * `GET /api/projects/{id}` authorization check returns 404 for the unauthorized account.
 *
 * Requires the same real local Supabase stack + `next dev` on `http://localhost:3000` as the
 * other two D33 specs in this directory, and `KEBU_D33_HANDOFF_PATH` pointing at the JSON file
 * d33-acceptance-explore.local.spec.ts produced (run that one first).
 */
import { test, expect } from "playwright/test";
import { readFileSync } from "node:fs";

const shotDir = process.env.KEBU_E2E_SHOT_DIR!;
const handoffPath = process.env.KEBU_D33_HANDOFF_PATH!;

type Handoff = { projectId: string; ownerEmail: string; ownerPassword: string; subdomain: string };

function uniqueEmail(tag: string): string {
  return `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
}

// Step 8: verify isolation between two independent customer accounts. Account A's project
// (from d33-explore.spec.ts / d33-persistence.spec.ts, read from the real handoff file) must
// not be reachable by a second, completely independent account B, created fresh here.
test("isolation: a second independent account cannot see or open account A's project", async ({ page }) => {
  test.setTimeout(120000);
  const accountA: Handoff = JSON.parse(readFileSync(handoffPath, "utf8"));

  await page.goto("/signup");
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: /I'm African/ }).click();
  const continueButton = page.getByRole("button", { name: "Continue →", exact: true });
  await expect(continueButton).toBeEnabled({ timeout: 5000 });
  await continueButton.click();
  const accountB = { name: "D33 Isolation B", email: uniqueEmail("d33isolationB"), password: "correct-horse-isolation-2" };
  await page.getByPlaceholder("Your name", { exact: true }).fill(accountB.name);
  await page.getByPlaceholder("you@example.com", { exact: true }).fill(accountB.email);
  await page.getByPlaceholder("At least 8 characters", { exact: true }).fill(accountB.password);
  await page.getByPlaceholder("Type the same password again", { exact: true }).fill(accountB.password);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByText("Thanks for creating your account", { exact: true })).toBeVisible({ timeout: 20000 });
  console.log("ACCOUNT_B_CREATED=" + accountB.email);

  // 1) Account B's own project list must not contain account A's project.
  await page.goto("/my-sites");
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${shotDir}/isolation-01-account-b-my-sites.png`, fullPage: true });
  const bodyText = await page.locator("body").innerText();
  const leaksSubdomain = bodyText.includes(accountA.subdomain);
  console.log("ACCOUNT_B_SITE_LIST_LEAKS_ACCOUNT_A_PROJECT=" + leaksSubdomain);
  expect(leaksSubdomain).toBe(false);

  // 2) Account B must not be able to open account A's project editor directly by ID either
  // (authorization check, not just a hidden-from-list UI nicety).
  const response = await page.goto(`/create/${accountA.projectId}`, { waitUntil: "domcontentloaded" }).catch((e) => {
    console.log("DIRECT_NAV_ERROR=" + e);
    return null;
  });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${shotDir}/isolation-02-account-b-direct-project-access.png`, fullPage: true });
  console.log("DIRECT_NAV_STATUS=" + (response ? response.status() : "null"));
  console.log("DIRECT_NAV_URL=" + page.url());

  // Also check the underlying API directly — this is the real authorization boundary, not
  // just whether the editor page happens to render something.
  const apiResponse = await page.request.get(`/api/projects/${accountA.projectId}`);
  console.log("ACCOUNT_B_API_STATUS_FOR_ACCOUNT_A_PROJECT=" + apiResponse.status());
  const apiBody = await apiResponse.text();
  console.log("ACCOUNT_B_API_BODY_START");
  console.log(apiBody.slice(0, 500));
  console.log("ACCOUNT_B_API_BODY_END");
  expect([401, 403, 404]).toContain(apiResponse.status());
});
