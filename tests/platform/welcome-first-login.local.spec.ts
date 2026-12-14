import { test, expect, type BrowserContext } from "playwright/test";

/**
 * Real first-login flow: /welcome's actual intent picker -> real
 * /api/me/kebu-setup + /api/me/opportunity-profile persistence (real SQL,
 * via scripts/verify-welcome-first-login-local-ui.mjs's PGlite-backed
 * fixture) -> real routing to the real Liguey destination
 * (/liguey, app/liguey/page.tsx — not a stub). Session is injected the
 * same way tests/platform/liguey.local.spec.ts does: a real
 * @supabase/ssr-shaped cookie, validated server-side by the real
 * middleware's own supabase.auth.getUser() call — not a client-side
 * assumption.
 */
const newcomer = "11111111-1111-4111-8111-111111111111";
// Matches scripts/verify-welcome-first-login-local-ui.mjs's BACKEND_PORT —
// the fixture Postgres/REST backend, a different origin from the real
// `next dev` app (baseURL) this spec navigates.
const backendOrigin = "http://127.0.0.1:38471";

function fixtureToken(id: string): string {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return [
    Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url"),
    Buffer.from(JSON.stringify({ sub: id, exp })).toString("base64url"),
    "fixture",
  ].join(".");
}

async function session(context: BrowserContext, id: string, origin: string) {
  const token = fixtureToken(id);
  const exp = Math.floor(Date.now() / 1000) + 3600;
  await context.addCookies([{
    name: "sb-127-auth-token",
    value: "base64-" + Buffer.from(JSON.stringify({
      access_token: token, refresh_token: "fixture", expires_at: exp, expires_in: 3600, token_type: "bearer",
      user: { id, email: id + "@example.test", app_metadata: {}, user_metadata: {} },
    })).toString("base64url"),
    url: origin, sameSite: "Lax",
  }]);
}

test("a brand-new account is asked what it's trying to do, and a real answer routes to the real Liguey destination", async ({ page, baseURL, request }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await session(page.context(), newcomer, baseURL!);

  // 1. First login genuinely shows the real question — not a dismissable
  // modal, a full real page with real options, reached via the app's own
  // real first-login redirect contract (app/dashboard/page.tsx redirects
  // here whenever the real server-tracked onboardingComplete flag is false).
  await page.goto("/welcome");
  await expect(page.getByRole("heading", { name: /One place for your work,/ })).toBeVisible();
  await page.getByRole("button", { name: "Make Kebu mine →" }).click();
  await expect(page.getByRole("heading", { name: "What should Kebu help you do?" })).toBeVisible();

  // 2. A real option: finding work or hiring (Liguey) — this is the gap
  // the founder's instruction named as missing from the first-login
  // picker; it must now be a real, selectable choice.
  const findWork = page.getByRole("button", { name: /Find work or hire/ });
  await expect(findWork).toBeVisible();
  await findWork.click();
  await expect(page.getByRole("button", { name: "Continue →" })).toBeEnabled();
  await page.getByRole("button", { name: "Continue →" }).click();

  // 3. The tool picker step must have auto-recommended the real Liguey
  // app for this intent (not left the user with nothing selected).
  await expect(page.getByRole("heading", { name: "Choose what belongs in your Kebu." })).toBeVisible();
  const liguey = page.getByRole("button", { name: /Liguey/ });
  await expect(liguey).toBeVisible();
  await expect(liguey).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Continue →" }).click();

  // 4. Identity step — keep the default and move on.
  await expect(page.getByRole("heading", { name: "How should Kebu think about you?" })).toBeVisible();
  await page.getByRole("button", { name: "Continue →" }).click();

  // 5. Discovery step is optional — skip straight through.
  await expect(page.getByRole("heading", { name: /Give Search and Opportunity OS a head start/ })).toBeVisible();
  await page.getByRole("button", { name: "Continue →" }).click();

  // 6. Finish — the real destination button names the real first tool.
  const finishButton = page.getByRole("button", { name: /Start with Liguey/ });
  await expect(finishButton).toBeVisible();
  await finishButton.click();

  // 7. Real routing to the real, already-built Liguey app — not a 404,
  // not a placeholder, the actual worker home (app/liguey/page.tsx).
  await page.waitForURL("**/liguey", { timeout: 15000 });
  await expect(page.getByRole("heading", { name: "Liguey" })).toBeVisible();

  // 8. The real server-tracked flag is now true — read back over the same
  // real REST contract the app itself uses, proving this is genuine
  // Postgres persistence, not an in-memory/client-only flag.
  const row = await request.get(`${backendOrigin}/rest/v1/user_profiles`, {
    params: { id: `eq.${newcomer}`, select: "kebu_setup" },
    headers: { authorization: `Bearer ${fixtureToken(newcomer)}` },
  });
  const [profile] = await row.json();
  expect(profile.kebu_setup.onboardingComplete).toBe(true);
  expect(profile.kebu_setup.intents).toContain("find_work");
  expect(profile.kebu_setup.tools).toContain("liguey");

  // 9. A second "login" (a fresh navigation to /welcome, the real
  // middleware-gated route) never re-asks — it bounces straight back,
  // same as any already-onboarded user.
  await page.goto("/welcome");
  await page.waitForURL((url) => url.pathname !== "/welcome", { timeout: 10000 });
  expect(new URL(page.url()).pathname).not.toBe("/welcome");

  // 10. The choice is still revisitable later, from Settings — not a
  // one-time-only decision with no way back.
  await page.goto("/settings");
  const personalization = page.getByRole("link", { name: /Personalization/ });
  await expect(personalization).toHaveAttribute("href", "/welcome?edit=1");
  await personalization.click();
  await expect(page.getByRole("heading", { name: /One place for your work,/ })).toBeVisible();

  expect(errors).toEqual([]);
});
