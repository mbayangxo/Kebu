/**
 * Regression coverage for supabase/migrations/20261226050000_remaining_commerce_and_blog_slices.sql
 * (restoring the archived migrations_archive/legacy/066_remaining_slices.sql schema that four
 * real routes depended on without it ever having been re-applied forward of the 2026-09
 * migration-history reconciliation). Confirms, against a real migrated local Postgres, that
 * GET /api/projects/{id}/{blog-posts,gift-cards,subscriptions,reviews} all return real 200s
 * with the expected empty-array shape for a brand-new project, instead of the 500 they used
 * to return when project_blog_posts/shop_gift_cards/shop_subscriptions/product_reviews didn't
 * exist.
 *
 * Requires the same real local Supabase stack + `next dev` on `http://localhost:3000` as the
 * D33 acceptance specs in this directory, with the above migration applied.
 */
import { test, expect } from "playwright/test";

function uniqueEmail(tag: string): string {
  return `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
}

test("the four routes that depended on the restored migration return real 200s, not 500s", async ({ page }) => {
  test.setTimeout(180000);
  await page.goto("/signup");
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: /I'm African/ }).click();
  const cb = page.getByRole("button", { name: "Continue →", exact: true });
  await expect(cb).toBeEnabled({ timeout: 5000 });
  await cb.click();
  const email = uniqueEmail("verify066");
  await page.getByPlaceholder("Your name", { exact: true }).fill("Verify 066");
  await page.getByPlaceholder("you@example.com", { exact: true }).fill(email);
  await page.getByPlaceholder("At least 8 characters", { exact: true }).fill("correct-horse-verify066-1");
  await page.getByPlaceholder("Type the same password again", { exact: true }).fill("correct-horse-verify066-1");
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByText("Thanks for creating your account", { exact: true })).toBeVisible({ timeout: 20000 });

  await page.goto("/create/new?mode=blank");
  await page.getByRole("textbox", { name: "Site name", exact: true }).fill("Verify 066 Site");
  await page.getByRole("textbox", { name: /Site address/ }).fill(`verify066-${Date.now()}`);
  await page.getByRole("textbox", { name: "Short description", exact: true }).fill("Verifying migration 066 restoration.");
  const createResponse = page.waitForResponse((res) => res.url().includes("/api/projects/create-website") && res.request().method() === "POST");
  await page.getByRole("button", { name: "Create & open editor →", exact: true }).click();
  const createBody = await (await createResponse).json();
  const projectId = createBody.project.id as string;
  console.log("PROJECT_ID=" + projectId);

  const blogPosts = await page.request.get(`/api/projects/${projectId}/blog-posts`);
  expect(blogPosts.status()).toBe(200);
  expect(await blogPosts.json()).toEqual({ posts: [] });

  const giftCards = await page.request.get(`/api/projects/${projectId}/gift-cards`);
  expect(giftCards.status()).toBe(200);
  expect(await giftCards.json()).toEqual({ giftCards: [] });

  const subscriptions = await page.request.get(`/api/projects/${projectId}/subscriptions`);
  expect(subscriptions.status()).toBe(200);
  expect(await subscriptions.json()).toEqual({ subscriptions: [] });

  const reviews = await page.request.get(`/api/projects/${projectId}/reviews`);
  expect(reviews.status()).toBe(200);
  expect(await reviews.json()).toEqual({ reviews: [] });
});
