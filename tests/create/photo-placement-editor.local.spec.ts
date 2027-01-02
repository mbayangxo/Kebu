/**
 * Full Builder persistence for placing a library photo on a free-positioning
 * collage. The collage sits below the first screen, so the placement overlay
 * must cover the scrolled canvas. Reload must keep the saved coordinates.
 * Use the same loopback host as NEXT_PUBLIC_SUPABASE_URL.
 */
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, type Page } from "playwright/test";

const PHOTO = join(tmpdir(), "kebu-photo-place.png");
// 1×1 PNG is enough for upload and persistence; the assertion is the saved coordinates.
writeFileSync(PHOTO, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));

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

test("a photo placed on a scrolled collage survives reload", async ({ page }) => {
  test.setTimeout(180_000);
  const owner = { name: "Photo Editor", email: uniqueEmail("photo-place"), password: "correct-horse-photo-1" };
  const subdomain = `photo-${Date.now().toString(36)}`;
  await signUp(page, owner);
  await logIn(page, owner);

  await page.goto("/create/new?mode=blank");
  await page.getByLabel("Site name").fill("Photo Placement");
  await page.getByLabel("Site address").fill(subdomain);
  await page.getByLabel("Short description").fill("A blank site used to place a library photo on a collage.");
  await page.getByRole("button", { name: "Create & open editor →" }).click();
  await expect(page).toHaveURL(/\/create\/[0-9a-f-]{36}/, { timeout: 60_000 });
  const projectId = page.url().match(/\/create\/([0-9a-f-]{36})/)?.[1];
  expect(projectId).toBeTruthy();

  await page.getByRole("button", { name: "+ Add section", exact: true }).click();
  await page.getByRole("dialog", { name: "Add a section" }).getByText("Cutout collage", { exact: true }).click();
  await expect(page.getByText("Cutout collage").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Draft saved")).toBeVisible({ timeout: 30_000 });

  await page.getByRole("button", { name: "Assets", exact: true }).click();
  await page.getByRole("button", { name: "+ Upload new file" }).click();
  await page.locator('input[type="file"]').first().setInputFiles(PHOTO);
  await expect(page.getByText("SELECTED CUTOUT")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Draft saved")).toBeVisible({ timeout: 30_000 });

  await page.getByRole("button", { name: "Assets", exact: true }).click();
  await page.getByRole("button", { name: "Place on canvas" }).first().click();
  const section = page.locator("[data-section-id]").filter({ hasText: "SCROLL TO MOVE CUTOUTS" }).last();
  for (let i = 0; i < 12; i++) {
    const current = await section.boundingBox();
    if (current && current.y > 160 && current.y < 420) break;
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(200);
  }
  const box = await section.boundingBox();
  expect(box).toBeTruthy();
  const overlay = await page.locator("[data-photo-placement]").boundingBox();
  expect(overlay?.height ?? 0).toBeGreaterThan(900);
  const x = box!.x + box!.width * 0.72;
  const y = Math.min(760, Math.max(180, box!.y + 220));
  await page.mouse.click(x, y);
  await expect(page.locator("[data-photo-placement]")).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByText("Draft saved")).toBeVisible({ timeout: 30_000 });

  const before = await page.request.get(`/api/projects/${projectId}`);
  expect(before.ok()).toBe(true);
  const beforeBody = await before.json();
  const beforeSection = (beforeBody.sections as Array<{ section_type: string; props: { extraCutouts?: Array<{ leftPct: number; topPct: number }> } }>).find((row) => row.section_type === "legally-blonde-hero");
  const placed = beforeSection?.props.extraCutouts?.find((cutout) => Math.abs(cutout.leftPct - 50) > 1 || Math.abs(cutout.topPct - 45) > 1);
  expect(placed).toBeTruthy();

  await page.reload();
  await expect(page.getByText("Cutout collage").first()).toBeVisible({ timeout: 30_000 });
  const after = await page.request.get(`/api/projects/${projectId}`);
  expect(after.ok()).toBe(true);
  const afterBody = await after.json();
  const afterSection = (afterBody.sections as Array<{ section_type: string; props: { extraCutouts?: Array<{ leftPct: number; topPct: number; src: string }> } }>).find((row) => row.section_type === "legally-blonde-hero");
  const restored = afterSection?.props.extraCutouts?.find((cutout) => Math.abs(cutout.leftPct - placed!.leftPct) < 0.01 && Math.abs(cutout.topPct - placed!.topPct) < 0.01);
  expect(restored?.src).toContain("/storage/v1/object/public/site-assets/");
  expect(afterSection?.props.extraCutouts).toHaveLength(2);
});
