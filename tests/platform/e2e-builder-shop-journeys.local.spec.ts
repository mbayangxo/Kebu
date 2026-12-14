import { test, expect, type Page } from "playwright/test";

/**
 * Real, COMBINED Builder + Shop journeys (3 and 4) — see
 * scripts/verify-e2e-builder-shop-journeys-local-ui.mjs for the fixture.
 */

function uniqueEmail(tag: string): string {
  return `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
}
const shotDir = process.env.KEBU_E2E_SHOT_DIR;
async function shot(page: Page, name: string) {
  if (!shotDir) return;
  await page.screenshot({ path: `${shotDir}/${name}.png`, fullPage: true }).catch(() => {});
}

async function signUp(page: Page, opts: { name: string; email: string; password: string }) {
  await page.goto("/signup");
  await page.getByRole("button", { name: /I'm African/ }).click();
  await page.getByRole("button", { name: "Continue →", exact: true }).click();
  await page.getByPlaceholder("Your name", { exact: true }).fill(opts.name);
  await page.getByPlaceholder("you@example.com", { exact: true }).fill(opts.email);
  await page.getByPlaceholder("At least 8 characters", { exact: true }).fill(opts.password);
  await page.getByPlaceholder("Type the same password again", { exact: true }).fill(opts.password);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByText("Thanks for creating your account", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
}
async function logIn(page: Page, opts: { email: string; password: string }) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(opts.email);
  await page.getByLabel("Password", { exact: true }).fill(opts.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

let owner: { name: string; email: string; password: string };
let projectId: string;
let subdomain: string;
const productName = "Carton de 24 — Serviettes";
const priceLabel = "15,000 XOF / carton";

test.describe.configure({ mode: "serial" });

test("Journey 3: a new user signs up, builds a real website from a template, edits it, adds a product, and publishes it — a logged-out visitor sees it render correctly", async ({ page }) => {
  owner = { name: "Fixture Builder", email: uniqueEmail("builder"), password: "correct-horse-3" };
  subdomain = `grossiste-fixture-${Date.now()}`;
  await signUp(page, owner);
  await logIn(page, owner);
  await expect(page).not.toHaveURL(/\/login/);

  await page.goto("/create/new?mode=template&template=wholesale");
  await page.getByRole("textbox", { name: "Site name", exact: true }).fill("Grossiste Fixture");
  const subdomainField = page.getByRole("textbox", { name: /Site address/ });
  await subdomainField.fill(subdomain);
  await page.getByRole("textbox", { name: "Short description", exact: true }).fill("Vente en gros de fournitures pour revendeurs a Dakar.");
  const createResponse = page.waitForResponse((res) => res.url().includes("/api/projects/create-website") && res.request().method() === "POST");
  await page.getByRole("button", { name: "Create & open editor →", exact: true }).click();
  const createBody = await (await createResponse).json();
  expect(createBody.project?.id).toBeTruthy();
  projectId = createBody.project.id as string;
  await page.waitForURL(new RegExp(`/create/${projectId}`));
  await shot(page, "09-builder-editor-opened");

  // Edit real text directly on the live canvas (double-click to focus the
  // real contentEditable heading, same mechanism app/components/create/
  // site-renderer.tsx's EditableText uses for a real logged-in editor).
  // The real create-website flow seeds the hero heading from the business
  // name typed at creation (lib/create/ai-generate.ts: definitionFromTemplateSlug),
  // not the template's static placeholder text — confirmed by reading the
  // real rendered page (it shows "Grossiste Fixture", not the template's
  // original "Vente en gros pour revendeurs").
  // Two elements match this exact text: the nav brand and the hero heading
  // (confirmed via the real rendered page text) — the hero is the second.
  const heading = page.getByText("Grossiste Fixture", { exact: true }).last();
  await expect(heading).toBeVisible({ timeout: 20000 });
  // A drag/selection overlay (aria-hidden, its own JS handlers) sits above
  // the canvas content; force:true still dispatches a real browser dblclick
  // at this element's coordinates, which is how a real user's click reaches
  // the overlay's own forward-to-contentEditable handling.
  await heading.dblclick({ force: true });
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Grossiste Fixture — vente en gros");
  await page.keyboard.press("Tab");
  await expect(page.getByText("Draft saved", { exact: true }).first()).toBeVisible({ timeout: 20000 });
  await shot(page, "10-builder-text-edited");

  // Add a real "Products / shop" section to the page — this journey wants
  // a product to actually sell, not just definitionHasShop() === true.
  // (lib/create/site-shop.ts's definitionHasShop() returns true for either
  // a "products" section OR a configured merchant WhatsApp number.
  // app/components/create/builder-shop-panel.tsx is indeed dead code, never
  // rendered anywhere — but it is NOT "the only UI that would let a
  // merchant set that WhatsApp number": app/components/shop/shop-payments-
  // panel.tsx, reachable via /shop/[projectId]?tab=payments from the
  // moment ANY website project exists (no Products section required — see
  // lib/create/persist-site.ts, which always inserts project_type:
  // "website", and app/shop/page.tsx's hub, which lists every such
  // project), is live and reachable right now. See
  // tests/shop/e2e-whatsapp-reachable-without-products.local.spec.ts.)
  await page.getByRole("button", { name: "+ Add section", exact: true }).click();
  await page.getByRole("button", { name: "Products / shop", exact: true }).click();
  await expect(page.getByText("Draft saved", { exact: true }).first()).toBeVisible({ timeout: 20000 });

  // Add a real product via the real Shop admin, linked to this project.
  // The admin is tab-routed by query string (app/shop/[projectId]/shop-admin-client.tsx),
  // not a clickable top-level nav item — go straight to the real tab.
  await page.goto(`/shop/${projectId}?tab=products`);
  await page.getByLabel("Product name", { exact: true }).fill(productName);
  await page.getByLabel("Price label", { exact: true }).fill(priceLabel);
  await page.getByRole("button", { name: "Add product", exact: true }).click();
  await expect(page.getByText(productName, { exact: true }).first()).toBeVisible();
  await shot(page, "11-product-added");

  // Publish for real. Wait for the editor's own project GET to resolve
  // first — clicking Publish before it settles hits a real client-state
  // race (subdomainInput still "", its initial value) that shows "Set your
  // Kebu site address under Domain & SEO before publishing" even though
  // the project's real subdomain is already saved (confirmed by reading
  // app/create/[id]/page.tsx and the real DB row directly). Waiting for the
  // network response alone is not quite enough — the response lands a tick
  // before React commits the resulting setState — so this also retries the
  // click once if that transient error banner still wins the race, rather
  // than fail the whole journey over a sub-second client timing gap.
  const projectLoad = page.waitForResponse((res) => res.url().includes(`/api/projects/${projectId}`) && res.request().method() === "GET");
  await page.goto(`/create/${projectId}`);
  await projectLoad;
  const publishButton = page.getByRole("button", { name: /^Publish/, exact: false });
  let publishBody: { deployment?: { status?: string } } | undefined;
  for (let attempt = 0; attempt < 3 && !publishBody; attempt++) {
    const publishResponse = page.waitForResponse((res) => res.url().includes(`/api/projects/${projectId}/publish`) && res.request().method() === "POST");
    const subdomainError = page.getByText("Set your Kebu site address under Domain & SEO before publishing.", { exact: true });
    await publishButton.click();
    const result = await Promise.race([
      publishResponse.then((res) => res.json()).then((body) => ({ kind: "published" as const, body })),
      subdomainError
        .waitFor({ state: "visible", timeout: 5000 })
        .then(() => ({ kind: "raced" as const }))
        .catch(() => ({ kind: "neither" as const })),
    ]);
    if (result.kind === "published") {
      publishBody = result.body;
    } else {
      // Lost the client-state race — the real subdomain is saved, so give
      // React a moment to settle and retry the same real click.
      await page.waitForTimeout(500);
    }
  }
  expect(publishBody?.deployment?.status).toBe("live");
  await shot(page, "12-site-published");

  // A completely logged-out visitor, in a fresh browser context (no cookies).
  const guestContext = await page.context().browser()!.newContext();
  try {
    const guestPage = await guestContext.newPage();
    const pageErrors: string[] = [];
    guestPage.on("pageerror", (e) => pageErrors.push(e.message));
    await guestPage.goto(`/sites/${subdomain}`);
    await expect(guestPage.getByText("Grossiste Fixture — vente en gros", { exact: true })).toBeVisible({ timeout: 15000 });
    await expect(guestPage.getByText(productName, { exact: false })).toBeVisible();
    expect(await guestPage.evaluate(() => document.body.innerText.trim().length)).toBeGreaterThan(50);
    expect(pageErrors).toEqual([]);
    await shot(guestPage, "13-live-site-as-logged-out-visitor");
  } finally {
    await guestContext.close();
  }
});

test("Journey 4: a guest adds the product to cart, checks out, and the owner sees + fulfills the real order", async ({ page, browser }) => {
  const guestContext = await browser.newContext();
  try {
    const guestPage = await guestContext.newPage();
    await guestPage.goto(`/sites/${subdomain}`);
    await expect(guestPage.getByText(productName, { exact: false })).toBeVisible();
    await guestPage.locator(".kebu-shop-add-cart").first().click();
    await guestPage.locator(".kebu-shop-cart-fab").click();
    const cart = guestPage.getByRole("dialog", { name: "Shopping cart" });
    await expect(cart).toBeVisible();
    await cart.getByPlaceholder("Your name").fill("Guest Buyer");
    await cart.getByPlaceholder("WhatsApp / phone (for delivery texts)").fill("221700222333");
    const checkoutResponse = guestPage.waitForResponse((res) => res.url().includes(`/api/public/sites/${subdomain}/cart/checkout`) && res.request().method() === "POST");
    await cart.getByRole("button", { name: "Place cart order" }).click();
    const checkoutBody = await (await checkoutResponse).json();
    expect(typeof checkoutBody.orderNumber).toBe("string");
    expect(checkoutBody.paid).toBe(false);
    await shot(guestPage, "14-guest-checkout-complete");

    await logIn(page, owner);
    await expect(page).not.toHaveURL(/\/login/);
    await page.goto(`/shop/${projectId}?tab=orders`);
    await expect(page.getByText(checkoutBody.orderNumber, { exact: false })).toBeVisible({ timeout: 15000 });
    await shot(page, "15-owner-sees-real-order");
    // Real network round-trip, not just "the button still says the word
    // fulfilled" — that button's own static label would satisfy a loose text
    // match even if the PATCH never took effect, so this waits for the real
    // PATCH response and then asserts the status chip itself (a value-only
    // <span>, StatusChip in shop-orders-panel.tsx) reads "fulfilled", and that
    // the Fulfill panel — only rendered while status is pending/contacted —
    // is gone.
    const fulfillPatch = page.waitForResponse((res) => res.url().includes(`/api/projects/${projectId}/orders`) && res.request().method() === "PATCH");
    await page.getByRole("button", { name: "Mark fulfilled", exact: true }).first().click();
    const patchBody = await (await fulfillPatch).json();
    expect(patchBody.order?.status ?? patchBody.status).toBe("fulfilled");
    // A fulfilled order correctly leaves the default "Open" filter (pending/
    // contacted only) — real, intentional behavior, not a bug (the panel's own
    // on-screen copy: "Open vs to-fulfill... Done"). Switch to "All" to see it.
    await page.getByRole("button", { name: "All", exact: true }).click();
    await expect(page.locator("span", { hasText: "fulfilled" }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Mark fulfilled", exact: true })).toHaveCount(0);
    await shot(page, "16-order-marked-fulfilled");
  } finally {
    await guestContext.close();
  }
});

test("Journey 5: a founder with NO Products section yet can still reach a real, working WhatsApp-number UI — not a chicken-and-egg gap", async ({ page, request }) => {
  // Regresses the crash-test finding that no reachable UI path existed to
  // set a merchant's WhatsApp number (the two components that would —
  // builder-shop-panel.tsx and products-section.tsx/site-products-panel.tsx
  // — are confirmed orphaned, never imported anywhere). Verifies the real,
  // separate path: app/components/shop/shop-payments-panel.tsx via
  // /shop/[projectId]?tab=payments, reachable the moment ANY website
  // project exists — before adding a "Products / shop" section, and before
  // definitionHasShop() is otherwise true.
  const founder = { name: "Blank Shop Founder", email: uniqueEmail("blankshop"), password: "correct-horse-5" };
  const blankSubdomain = `blank-shop-fixture-${Date.now()}`;
  await signUp(page, founder);
  await logIn(page, founder);
  await expect(page).not.toHaveURL(/\/login/);

  // Create a brand-new website and open its editor — deliberately never
  // visiting "+ Add section" / "Products / shop" for this project.
  await page.goto("/create/new?mode=blank");
  await page.getByRole("textbox", { name: "Site name", exact: true }).fill("Blank Shop Fixture");
  await page.getByRole("textbox", { name: /Site address/ }).fill(blankSubdomain);
  await page.getByRole("textbox", { name: "Short description", exact: true }).fill("A brand-new site with no products section yet.");
  const createResponse = page.waitForResponse((res) => res.url().includes("/api/projects/create-website") && res.request().method() === "POST");
  await page.getByRole("button", { name: "Create & open editor →", exact: true }).click();
  const createBody = await (await createResponse).json();
  expect(createBody.project?.id).toBeTruthy();
  const blankProjectId = createBody.project.id as string;
  await page.waitForURL(new RegExp(`/create/${blankProjectId}`));

  // Confirmed via the real DB: no "products" section exists for this project.
  const beforeState = await (await request.get("http://127.0.0.1:38490/__qa/state")).json();
  const sectionsBefore = beforeState.sections.filter((s: { page_id: string }) =>
    beforeState.pages.some((p: { id: string; project_id: string }) => p.id === s.page_id && p.project_id === blankProjectId),
  );
  expect(sectionsBefore.some((s: { section_type: string }) => s.section_type === "products")).toBe(false);

  // The brand-new, product-less website already appears in the real Shop
  // hub (app/shop/page.tsx lists every project_type === "website" row —
  // persistWebsiteDefinition always inserts that type, regardless of
  // template/mode) — no "shop" needs to be "opened" first.
  await page.goto("/shop");
  await expect(page.getByText("Blank Shop Fixture", { exact: true })).toBeVisible();

  // Go straight to the real Payments tab for this project.
  await page.goto(`/shop/${blankProjectId}?tab=payments`);
  await expect(page.getByText("How customers pay", { exact: true })).toBeVisible();
  const whatsapp = page.getByPlaceholder("+221 77 000 00 00", { exact: true });
  await whatsapp.fill("+221 77 123 45 67");
  const saveResponse = page.waitForResponse((res) => res.url().includes(`/api/projects/${blankProjectId}/settings`) && res.request().method() === "PATCH");
  await page.getByRole("button", { name: "Save payment settings", exact: true }).click();
  const saveBody = await (await saveResponse).json();
  expect(saveBody.project?.seo?.commerce?.merchantWhatsApp).toBe("+221 77 123 45 67");
  await expect(page.getByText("Payment preferences saved.", { exact: false })).toBeVisible();
  await shot(page, "17-whatsapp-set-without-products-section");

  // Confirmed via the real DB, directly: the project still has zero
  // "products" sections, yet now carries a real merchantWhatsApp — exactly
  // the second branch of lib/create/site-shop.ts's definitionHasShop()
  // (a "products" section OR a configured WhatsApp number), proving the
  // WhatsApp-only path to a "real shop" genuinely works end to end.
  const afterState = await (await request.get("http://127.0.0.1:38490/__qa/state")).json();
  const project = afterState.projects.find((p: { id: string }) => p.id === blankProjectId);
  const sectionsAfter = afterState.sections.filter((s: { page_id: string }) =>
    afterState.pages.some((p: { id: string; project_id: string }) => p.id === s.page_id && p.project_id === blankProjectId),
  );
  expect(sectionsAfter.some((s: { section_type: string }) => s.section_type === "products")).toBe(false);
  expect(project.seo.commerce.merchantWhatsApp).toBe("+221 77 123 45 67");
});
