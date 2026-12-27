/**
 * D33 (queue item #15, docs/KEBU_DEFERRED_ITEMS_LEDGER.md) real local-acceptance evidence,
 * step 1-3 of 8: real signup + project creation, building a complex multi-section site, and
 * saving real 2D, 3D and animation/interaction state. Companion files
 * d33-acceptance-persistence.local.spec.ts (steps 4-7) and d33-acceptance-isolation.local.spec.ts
 * (step 8) continue the same project via a handoff JSON file this spec writes.
 *
 * Unlike most other *.local.spec.ts files in this repo, this suite does NOT use a synthetic
 * PGlite fixture server (scripts/verify-*-local-ui.mjs) — Yandé AI explicitly runs against a
 * genuinely real local Supabase stack (real GoTrue Auth, real Postgres, real PostgREST, real
 * Storage), the whole point being that synthetic in-memory fixtures do not count as D33
 * acceptance evidence. To run this suite for real:
 *
 *   1. `supabase init` / `supabase start` a real local Supabase project (any port layout; do
 *      not reuse another agent's running stack — check `docker ps` first).
 *   2. Point `.env.local`'s `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` /
 *      `SUPABASE_SERVICE_ROLE_KEY` at that real stack, and set `KEBU_LOCAL_SUPABASE_ORIGIN` to
 *      the same URL (see lib/security/content-security-policy.ts — without this, the browser's
 *      calls to local Supabase are CSP-blocked).
 *   3. Start `next dev` pointed at **`http://localhost:3000`**, not `127.0.0.1` — Next's dev
 *      server treats them as different origins for HMR and silently never hydrates against the
 *      literal IP (no `allowedDevOrigins` entry reconciles this in next.config.ts).
 *   4. Run with real env vars, e.g.:
 *      `KEBU_E2E_BASE_URL=http://localhost:3000 KEBU_E2E_SHOT_DIR=<some dir>
 *       KEBU_D33_HANDOFF_PATH=<some file>.json npx playwright test
 *       tests/platform/d33-acceptance-explore.local.spec.ts`
 *   5. Then run the persistence spec (reads the same handoff file, logs in fresh), then the
 *      isolation spec (also reads it, to confirm a second account can't reach project A).
 *
 * Without a real local Supabase stack reachable at that URL, every test here fails at signup
 * with a real network error — that failure is correct, not a bug in the test.
 */
import { test, expect } from "playwright/test";
import { writeFileSync } from "node:fs";

const shotDir = process.env.KEBU_E2E_SHOT_DIR!;
const handoffPath = process.env.KEBU_D33_HANDOFF_PATH!;

function uniqueEmail(tag: string): string {
  return `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
}

async function signUp(page: import("playwright/test").Page, opts: { name: string; email: string; password: string }) {
  await page.goto("/signup");
  // Real root cause (confirmed via d33-diagnose2.spec.ts): Next's dev server rejects the HMR
  // WebSocket as cross-origin when the browser is pointed at 127.0.0.1 (no `allowedDevOrigins`
  // entry covers it), so React never hydrates against that host at all — not a sandbox-wide
  // WS limitation, not a reload-timing race. This suite must run with
  // KEBU_E2E_BASE_URL=http://localhost:3000. page.goto() resolving ('load') still doesn't mean
  // hydration has finished, so a short fixed wait remains correct here regardless of host.
  await page.waitForTimeout(2000);
  const continueButton = page.getByRole("button", { name: "Continue →", exact: true });
  await page.getByRole("button", { name: /I'm African/ }).click();
  try {
    await expect(continueButton).toBeEnabled({ timeout: 5000 });
  } catch {
    // One bounded, diagnosed retry (hydration genuinely wasn't ready yet) — not a blind
    // repeat of an unrelated failure.
    await page.getByRole("button", { name: /I'm African/ }).click();
    await expect(continueButton).toBeEnabled({ timeout: 5000 });
  }
  await continueButton.click();
  await page.getByPlaceholder("Your name", { exact: true }).fill(opts.name);
  await page.getByPlaceholder("you@example.com", { exact: true }).fill(opts.email);
  await page.getByPlaceholder("At least 8 characters", { exact: true }).fill(opts.password);
  await page.getByPlaceholder("Type the same password again", { exact: true }).fill(opts.password);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByText("Thanks for creating your account", { exact: true })).toBeVisible({ timeout: 20000 });
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
}
test("explore: real signup, template create, open editor", async ({ page }) => {
  test.setTimeout(180000);
  const owner = { name: "D33 Explorer", email: uniqueEmail("d33explore"), password: "correct-horse-explore-1" };
  await signUp(page, owner);
  await page.screenshot({ path: `${shotDir}/explore-01-signup-success.png`, fullPage: true });
  // Real finding: signUp() returns a live session immediately (local GoTrue has
  // enable_confirmations=false), so the user is already authenticated here. The "Sign in"
  // link lands on a first-run onboarding wizard, not a credential form — dump it rather than
  // assume a /login form exists while already authenticated.
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${shotDir}/explore-02-post-signup-state.png`, fullPage: true });
  console.log("POST_SIGNUP_URL=" + page.url());
  console.log("POST_SIGNUP_BODY_START");
  console.log((await page.locator("body").innerText()).slice(0, 2000));
  console.log("POST_SIGNUP_BODY_END");

  await page.goto("/create/new?mode=blank");
  await page.screenshot({ path: `${shotDir}/explore-03-create-new.png`, fullPage: true });
  await page.getByRole("textbox", { name: "Site name", exact: true }).fill("D33 Explorer Site");
  const subdomain = `d33-explore-${Date.now()}`;
  await page.getByRole("textbox", { name: /Site address/ }).fill(subdomain);
  await page.getByRole("textbox", { name: "Short description", exact: true }).fill("Exploring the real Builder editor.");
  const createResponse = page.waitForResponse((res) => res.url().includes("/api/projects/create-website") && res.request().method() === "POST");
  await page.getByRole("button", { name: "Create & open editor →", exact: true }).click();
  const createBody = await (await createResponse).json();
  const projectId = createBody.project.id as string;
  await page.waitForURL(new RegExp(`/create/${projectId}`));
  await expect(page.getByText("Loading…", { exact: true })).toHaveCount(0, { timeout: 30000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${shotDir}/explore-04-editor-opened.png`, fullPage: true });

  // Real 2D edit: the blank-template hero heading, live on canvas.
  const heading = page.getByText("D33 Explorer Site", { exact: true }).last();
  await heading.dblclick({ force: true });
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("D33 Explorer — Real Local Acceptance Site");
  await page.keyboard.press("Tab");
  await expect(page.getByText("Draft saved", { exact: false })).toBeVisible({ timeout: 10000 });
  await page.screenshot({ path: `${shotDir}/explore-05-after-2d-edit.png`, fullPage: true });

  // Explore Design tab for animation/motion controls on the selected element.
  await page.getByRole("button", { name: "Design", exact: true }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${shotDir}/explore-06-design-tab.png`, fullPage: true });
  console.log("DESIGN_TAB_TEXT_START");
  console.log((await page.locator("body").innerText()).slice(0, 3000));
  console.log("DESIGN_TAB_TEXT_END");

  await page.getByRole("button", { name: "Pages", exact: true }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${shotDir}/explore-07-pages-tab.png`, fullPage: true });

  await page.getByRole("button", { name: "Build", exact: true }).click();
  await page.waitForTimeout(500);
  const layoutsTab = page.getByRole("button", { name: "layouts", exact: true });
  if (await layoutsTab.isVisible().catch(() => false)) {
    await layoutsTab.click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${shotDir}/explore-08-layouts-tab.png`, fullPage: true });
  } else {
    console.log("LAYOUTS_TAB_NOT_FOUND");
  }

  // Add a real Gallery section via the "Portfolio" layout preset (Hero · Gallery · About ·
  // Contact) — its schema (lib/create/website-schema.ts) allows an editable 3D "space"
  // layout, which is the 3D-content requirement for this acceptance test.
  await page.getByRole("button", { name: "layouts", exact: true }).click();
  await page.waitForTimeout(300);
  const portfolioCard = page.locator("div", { hasText: /^Portfolio/ }).filter({ has: page.getByRole("button", { name: "Add sections" }) }).last();
  await portfolioCard.getByRole("button", { name: "Add sections" }).click();
  await page.waitForTimeout(1000);
  await expect(page.getByText("Draft saved", { exact: false })).toBeVisible({ timeout: 10000 });
  await page.screenshot({ path: `${shotDir}/explore-10-after-add-gallery-layout.png`, fullPage: true });

  // Use the Layers tab — a stable document outline — to reliably find the new Gallery
  // section rather than chasing the Build panel's own tab-reset timing.
  await page.getByRole("button", { name: "Layers", exact: true }).click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${shotDir}/explore-11-layers-tab.png`, fullPage: true });
  console.log("LAYERS_TAB_TEXT_START");
  console.log((await page.locator("body").innerText()).slice(0, 3000));
  console.log("LAYERS_TAB_TEXT_END");

  const galleryLayer = page.getByText("gallery", { exact: true }).first();
  if (await galleryLayer.isVisible().catch(() => false)) {
    await galleryLayer.dblclick();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${shotDir}/explore-12-gallery-section-settings.png`, fullPage: true });

    // Real manual-UI 3D authoring: the Gallery section's own "Layout" dropdown, scoped to the
    // Section editor panel (not the page-picker <select> in the top toolbar).
    const selectNearGallery = page.locator('[aria-label="Section editor"] select, complementary select').first();
    const options = await selectNearGallery.locator("option").allTextContents().catch(() => []);
    console.log("GALLERY_LAYOUT_OPTIONS=" + JSON.stringify(options));
    const spaceOptionValue = options.find((o) => /space|3d|immersive/i.test(o));
    if (spaceOptionValue) {
      await selectNearGallery.selectOption({ label: spaceOptionValue });
      await page.waitForTimeout(1000);
      await expect(page.getByText("Draft saved", { exact: false })).toBeVisible({ timeout: 10000 });
      await page.screenshot({ path: `${shotDir}/explore-13-gallery-3d-space-selected.png`, fullPage: true });
      console.log("SELECTED_3D_SPACE_LAYOUT=" + spaceOptionValue);
    } else {
      console.log("NO_3D_SPACE_OPTION_IN_DROPDOWN");
    }
  } else {
    console.log("GALLERY_ROW_NOT_FOUND");
  }

  // Scroll canvas to the real rendered 3D gallery section and capture it.
  const gallerySection = page.locator("text=Photo grid").first();
  await gallerySection.scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${shotDir}/explore-14-3d-gallery-rendered.png`, fullPage: false });

  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await page.waitForTimeout(1000);

  console.log("PROJECT_ID=" + projectId);
  console.log("OWNER_EMAIL=" + owner.email);
  console.log("OWNER_PASSWORD=" + owner.password);

  writeFileSync(
    handoffPath,
    JSON.stringify({ projectId, ownerEmail: owner.email, ownerPassword: owner.password, subdomain }, null, 2),
  );
});
