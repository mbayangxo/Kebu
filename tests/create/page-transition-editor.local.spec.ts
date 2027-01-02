/**
 * Production Builder persistence for native page transitions.
 * Signs up on the disposable stack, creates a blank site, sets a page
 * transition in the Pages panel, reloads, and confirms the saved value.
 * Use the same loopback host as NEXT_PUBLIC_SUPABASE_URL. A localhost page
 * calling 127.0.0.1 auth is cross-origin and the gateway CORS response is rejected.
 */
import { test, expect, type Page } from "playwright/test";

function uniqueEmail(tag: string): string {
  return `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
}

async function signUp(page: Page, opts: { name: string; email: string; password: string }) {
  await page.goto("/signup");
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: /I'm African/ }).click();
  await page.getByRole("button", { name: "Continue →", exact: true }).click();
  await page.getByPlaceholder("Your name", { exact: true }).fill(opts.name);
  await page.getByPlaceholder("you@example.com", { exact: true }).fill(opts.email);
  await page.getByPlaceholder("At least 8 characters", { exact: true }).fill(opts.password);
  await page.getByPlaceholder("Type the same password again", { exact: true }).fill(opts.password);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByText("Thanks for creating your account", { exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
}

async function logIn(page: Page, opts: { email: string; password: string }) {
  await page.goto("/login");
  const email = page.getByLabel("Email", { exact: true });
  if (await email.isVisible().catch(() => false)) {
    await email.fill(opts.email);
    await page.getByLabel("Password", { exact: true }).fill(opts.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
  }
  await expect(page).not.toHaveURL(/\/login/, { timeout: 20_000 });
}

test("a page transition saved in the Builder Pages panel survives reload", async ({ page }) => {
  test.setTimeout(180_000);
  const owner = { name: "Transition Editor", email: uniqueEmail("page-transition"), password: "correct-horse-transition-1" };
  const subdomain = `transition-${Date.now().toString(36)}`;
  await signUp(page, owner);
  await logIn(page, owner);

  await page.goto("/create/new?mode=blank");
  await page.getByLabel("Site name").fill("Transition Fixture");
  await page.getByLabel("Site address").fill(subdomain);
  await page.getByLabel("Short description").fill("A blank site used to save a visitor navigation setting.");
  await page.getByRole("button", { name: "Create & open editor →" }).click();
  await expect(page).toHaveURL(/\/create\/[0-9a-f-]{36}/, { timeout: 60_000 });

  const pagesPanel = page.locator('aside[aria-label="Section editor"]');
  await page.getByRole("button", { name: "Pages", exact: true }).click();
  await expect(pagesPanel.getByText("Page transition", { exact: true })).toBeVisible({ timeout: 30_000 });
  await pagesPanel.getByText("Page transition", { exact: true }).click();
  await pagesPanel.getByLabel("How this page arrives / leaves").selectOption("fade");
  await expect(page.getByText("Draft saved")).toBeVisible({ timeout: 30_000 });

  await page.reload();
  await page.getByRole("button", { name: "Pages", exact: true }).click();
  await pagesPanel.getByText("Page transition", { exact: true }).click();
  await expect(pagesPanel.getByLabel("How this page arrives / leaves")).toHaveValue("fade");

  const publishResponse = page.waitForResponse((res) => res.url().includes("/publish") && res.request().method() === "POST");
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  expect((await publishResponse).ok()).toBe(true);
  await expect(page.getByRole("button", { name: "Published ✓" })).toBeVisible({ timeout: 30_000 });

  const guest = await page.context().browser()!.newContext();
  try {
    const visitor = await guest.newPage();
    await visitor.goto(`/sites/${subdomain}`);
    await expect(visitor.getByRole("heading", { name: "Transition Fixture" })).toBeVisible({ timeout: 20_000 });
    await expect(visitor.locator('meta[name="view-transition"]')).toHaveAttribute("content", "same-origin");
  } finally {
    await guest.close();
  }
});
