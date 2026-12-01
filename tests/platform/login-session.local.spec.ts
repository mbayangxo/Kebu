import { test, expect } from "playwright/test";

/**
 * Real /login UI -> real @supabase/ssr browser client -> loopback Auth
 * fixture -> real Next.js *server* middleware session check (not a
 * client-side assumption). See scripts/verify-login-session-local-ui.mjs,
 * whose edge server answers /auth/v1 itself and proxies everything else
 * (including the dev-server HMR WebSocket) to `next dev`, so
 * NEXT_PUBLIC_SUPABASE_URL is genuinely same-origin — this app's CSP
 * (`connect-src 'self' https:` in middleware.ts) would otherwise (correctly)
 * refuse a plain-http, different-port fetch, the same as it would for a
 * real attacker's exfil target.
 */
const email = "founder@example.test";
const password = "correct-horse-battery-staple";

async function waitForHydration(page: import("playwright/test").Page) {
  await page.waitForFunction(() => {
    const input = document.querySelector("#login-email") as (HTMLInputElement & Record<string, unknown>) | null;
    return input && Object.keys(input).some((key) => key.startsWith("__reactProps") &&
      typeof (input[key] as { onChange?: unknown })?.onChange === "function");
  });
}

test("a correct password signs the user in with a real, middleware-validated session that survives reload", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/login");
  await waitForHydration(page);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  // Real redirect away from /login, decided by the app only once a real session exists.
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 10000 });
  expect(new URL(page.url()).pathname).not.toBe("/login");

  const cookies = await page.context().cookies();
  const sessionCookie = cookies.find((c) => c.name.startsWith("sb-") && c.name.endsWith("-auth-token"));
  expect(sessionCookie, "a real Supabase session cookie must be set by @supabase/ssr after sign-in").toBeTruthy();

  // Reload: client-side React state is gone, so this only re-shows the
  // signed-in destination if the cookie + server middleware really hold.
  await page.reload();
  expect(page.url()).not.toContain("/login");

  // A *fresh* navigation (a new request through the real middleware, not a
  // client-side route guard) to a route the middleware protects when signed
  // out (/welcome) must NOT bounce back to /login if the session is
  // genuinely valid server-side.
  await page.goto("/welcome");
  await expect(page).not.toHaveURL(/\/login/);

  // Going to /login itself while already signed in should bounce to
  // /dashboard — decided by the server middleware's own getUser() call.
  await page.goto("/login");
  await page.waitForURL("**/dashboard", { timeout: 10000 });

  expect(errors).toEqual([]);
});

test("wrong credentials do not create a session", async ({ page }) => {
  await page.goto("/login");
  await waitForHydration(page);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill("totally-wrong-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("Invalid login credentials")).toBeVisible();
  const cookies = await page.context().cookies();
  expect(cookies.find((c) => c.name.startsWith("sb-") && c.name.endsWith("-auth-token"))).toBeFalsy();
  expect(page.url()).toContain("/login");
});
