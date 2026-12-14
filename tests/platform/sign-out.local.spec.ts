import { test, expect, type Page } from "playwright/test";

/**
 * Real /login UI -> real session cookie -> real Sign out control inside the
 * primary signed-in app shell (AppShell + KebuNavShell, the shell every
 * Dashboard/Business/Liguey/Shop page actually renders) -> real
 * supabase.auth.signOut() -> real middleware-enforced sign-out.
 *
 * Same loopback Auth fixture as tests/platform/login-session.local.spec.ts
 * (see scripts/verify-sign-out-local-ui.mjs): no hosted Supabase project.
 *
 * This directly regresses the crash-test finding that no reachable
 * "Sign out" control existed anywhere in the primary app shell — only
 * app/components/nav.tsx (secondary/marketing pages) had a working one, and
 * KebuAppSidebar/KebuSidebarAuthFooter (which would have put one in the main
 * shell) were dead code, never rendered. The fix wires a real Sign out
 * control directly into KebuNavShell (desktop rail icon + the mobile "More"
 * sheet) and into /account, reachable from Dashboard/Business/Liguey/Shop at
 * every screen width.
 */
const email = "founder@example.test";
const password = "correct-horse-battery-staple";

async function waitForHydration(page: Page) {
  await page.waitForFunction(() => {
    const input = document.querySelector("#login-email") as (HTMLInputElement & Record<string, unknown>) | null;
    return input && Object.keys(input).some((key) => key.startsWith("__reactProps") &&
      typeof (input[key] as { onChange?: unknown })?.onChange === "function");
  });
}

async function signIn(page: Page) {
  await page.goto("/login");
  await waitForHydration(page);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"), { timeout: 10000 });
}

async function sessionCookie(page: Page) {
  const cookies = await page.context().cookies();
  return cookies.find((c) => c.name.startsWith("sb-") && c.name.endsWith("-auth-token"));
}

async function expectSignedOutServerSide(page: Page) {
  // A fresh navigation through the real middleware (not a client-side route
  // guard) to a route the middleware protects when signed out must bounce
  // to /login once the session is genuinely gone server-side.
  await page.goto("/welcome");
  await page.waitForURL(/\/login/, { timeout: 10000 });
}

test.describe.configure({ mode: "serial" });

test("desktop: Sign out is reachable in the primary app shell's nav rail and really signs the user out", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await signIn(page);
  await page.goto("/dashboard");
  expect(await sessionCookie(page), "a real session cookie must exist while signed in").toBeTruthy();

  // The real primary app shell's desktop rail (KebuNavShell) — NOT the
  // secondary marketing Nav.
  const signOutButton = page.getByTestId("nav-rail-sign-out");
  await expect(signOutButton).toBeVisible();
  await signOutButton.click();

  await page.waitForURL((url) => url.pathname === "/", { timeout: 10000 });
  expect(await sessionCookie(page), "the session cookie must be cleared after a real sign-out").toBeFalsy();
  await expectSignedOutServerSide(page);

  expect(errors).toEqual([]);
});

test("mobile: Sign out is reachable via the shell's mobile \"More\" menu and really signs the user out", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await signIn(page);
  await page.goto("/dashboard");
  expect(await sessionCookie(page), "a real session cookie must exist while signed in").toBeTruthy();

  // The mobile bottom nav's "More" button must open a real, visible sheet
  // (it previously opened the desktop-only launcher panel, which stayed
  // `hidden` below the md breakpoint — a dead tap on mobile).
  await page.getByRole("button", { name: "More", exact: true }).click();
  const signOutButton = page.getByTestId("nav-mobile-sign-out");
  await expect(signOutButton).toBeVisible();
  await signOutButton.click();

  await page.waitForURL((url) => url.pathname === "/", { timeout: 10000 });
  expect(await sessionCookie(page), "the session cookie must be cleared after a real sign-out").toBeFalsy();
  await expectSignedOutServerSide(page);

  expect(errors).toEqual([]);
});

test("the /account page itself also carries a real, working Sign out control", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page);
  await page.goto("/account");
  expect(await sessionCookie(page)).toBeTruthy();

  const signOutButton = page.getByTestId("account-sign-out");
  await expect(signOutButton).toBeVisible();
  await signOutButton.click();

  await page.waitForURL((url) => url.pathname === "/", { timeout: 10000 });
  expect(await sessionCookie(page)).toBeFalsy();
  await expectSignedOutServerSide(page);
});
