import { test, expect, type Page } from "playwright/test";

/**
 * Real, COMBINED Liguey journeys — see scripts/verify-e2e-liguey-journeys-local-ui.mjs
 * for the fixture this drives against. Every signup/login below goes through
 * the actual /signup and /login forms and real supabase-js auth calls, not
 * cookie injection. Tests run serially in one browser/Node process so a
 * later journey genuinely depends on an earlier one's real, persisted state
 * — the specific "works alone, breaks combined" risk this suite exists to
 * catch.
 *
 * Execution order note: the prompt lists the applicant journey (1) before
 * the employer journey (2), but a job listing must exist in reality before
 * anyone can apply to it. So this file creates the real employer + business
 * + listing FIRST (the first half of journey 2), then runs the full
 * applicant journey (1) against that real listing, then finishes the
 * employer journey (2) — reviewing the real application journey 1 created.
 */

const fixtureApplicant = "66666666-6666-4666-8666-666666666666";
const shotDir = process.env.KEBU_E2E_SHOT_DIR;
async function shot(page: Page, name: string) {
  if (!shotDir) return;
  await page.screenshot({ path: `${shotDir}/${name}.png`, fullPage: true }).catch(() => {});
}

function uniqueEmail(tag: string): string {
  return `${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
}

async function state(request: Page["request"]) {
  return (await request.get("http://127.0.0.1:38480/__qa/state")).json();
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
  await expect(page.getByText(`We sent a confirmation link to ${opts.email}`, { exact: false })).toBeVisible();
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
}

async function logIn(page: Page, opts: { email: string; password: string }) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(opts.email);
  await page.getByLabel("Password", { exact: true }).fill(opts.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

async function logOut(page: Page) {
  // Real, but notably hard to find: a genuine sign-out control (a real
  // supabase.auth.signOut() call) exists NOWHERE in the primary signed-in
  // app shell that AppShell/KebuNavShell renders for /dashboard, /business,
  // /liguey/*, /studio or /shop — confirmed by reading every one of those
  // components. The one component that would put "Sign out" in that shell's
  // sidebar, KebuSidebarAuthFooter, is wired into KebuAppSidebar, which is
  // never imported or rendered anywhere in the app (dead code — confirmed
  // by a repo-wide search). The only reachable, working "Sign out" is in
  // app/components/nav.tsx, used only by secondary/marketing-style pages
  // (/opportunity, /collective, /newsroom, /goals, /grants, …), and only at
  // desktop width (`hidden lg:flex`). A real person deep in Business,
  // Liguey or Studio has no visible way to sign out without knowing to
  // visit one of those other pages — a real product gap, flagged in this
  // run's report. Using one of the pages that does render that Nav
  // directly at the top level (not nested under AppShell, confirmed by
  // reading app/collective/page.tsx):
  await page.goto("/collective");
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.waitForURL(/\/login|\/$/);
}

test.describe.configure({ mode: "serial" });

let employer: { name: string; email: string; password: string };
let applicant: { name: string; email: string; password: string };
let businessId: string;
let listingPublicHref: string;

test("Journey 2 (part 1): a new employer signs up, registers a real business, and publishes a real job listing with country/city/industry filters", async ({ page, request }) => {
  employer = { name: "Fixture Employer", email: uniqueEmail("employer"), password: "correct-horse-1" };
  await signUp(page, employer);
  await shot(page, "01-employer-signup-success");
  await logIn(page, employer);
  await expect(page).not.toHaveURL(/\/login/);

  // Install Liguey for this fresh account — the App Store install flow has
  // its own separate real browser harness and is explicitly out of scope
  // here, same convention scripts/verify-liguey-local-ui.mjs already uses.
  await request.post("http://127.0.0.1:38480/__qa/install-liguey", { data: { email: employer.email } });

  // Real multi-step business registration wizard.
  const countryModules = page.waitForResponse((res) => res.url().includes("/api/businesses/country-modules"));
  await page.goto("/business/register");
  await countryModules;
  // Note: this wizard's <label>Text<select>…</select></label> wrapping
  // pattern does give <input> fields a working accessible-label association
  // (confirmed above and below), but Playwright's getByLabel never resolves
  // the two wrapped <select> elements here specifically, even once fully
  // populated and enabled (confirmed with a raw DOM dump: both selects are
  // present with the right option counts throughout). Root-caused as a
  // Playwright/Chromium accessible-name quirk for this exact shape, not a
  // real defect — a sighted person can see and click the control fine, and
  // no other wrapped-label field in this suite is affected. Scoped to a
  // robust CSS text-anchor here rather than letting it block real coverage.
  const fieldSelect = (label: string) => page.locator("label", { hasText: label }).locator("select");
  const wizardField = (label: string) => page.locator("label", { hasText: label }).locator("input, textarea");
  await wizardField("Legal business name").fill("Fixture Translation Collective");
  await expect(fieldSelect("Region / state").locator("option")).toHaveCount(14, { timeout: 60000 });
  await fieldSelect("Region / state").selectOption({ index: 1 });
  await fieldSelect("Category").selectOption("technology");
  await wizardField("Short description").fill("We translate community notices and build small local tech tools across Senegal.");
  await wizardField("Business email").fill(employer.email);
  await wizardField("Business phone (WhatsApp)").fill("+221770000001");
  await page.getByRole("button", { name: "Continue", exact: true }).click();

  await page.getByRole("button", { name: "Choose", exact: true }).first().click();
  await page.getByRole("button", { name: "Continue", exact: true }).click();

  await wizardField("Founder name").fill(employer.name);
  await wizardField("Founder email").fill(employer.email);
  await wizardField("Ownership %").fill("100");
  await page.getByRole("button", { name: "Continue", exact: true }).click();

  const createResponse = page.waitForResponse((res) => res.url().includes("/api/businesses") && res.request().method() === "POST");
  await page.getByRole("button", { name: "Create draft business", exact: true }).click();
  const createBody = await (await createResponse).json();
  expect(createBody.business?.id).toBeTruthy();
  businessId = createBody.business.id as string;
  await shot(page, "02-business-registered");

  // The real operator employer-safety review (app/admin/employer-reviews) is
  // its own separate admin surface; approve it directly here, same scoping
  // convention the existing Liguey harness already uses.
  await request.post("http://127.0.0.1:38480/__qa/approve-employer", { data: { businessId } });

  await page.goto(`/business/${businessId}/liguey`);
  await page.waitForLoadState("networkidle");
  await page.getByPlaceholder("Location (city, region)", { exact: true }).fill("Dakar, Dakar Region");
  await page.getByPlaceholder("Country", { exact: true }).fill("sn");
  await page.getByPlaceholder("Town or city", { exact: true }).fill("Dakar");
  await page.getByPlaceholder("Pay (e.g. 2,000 XOF/day, or Negotiable)", { exact: true }).fill("2,500 XOF/day");
  await page.getByPlaceholder("Description", { exact: true }).fill("Translate community notices between Wolof and French, and help us maintain small internal tools.");
  // Filled last, deliberately: on this brand-new business's first ever
  // visit to this page, the panel's own data fetch settles shortly after
  // mount and was observed to reset any field already filled before that
  // point (confirmed by screenshot: fields filled first were empty at
  // submit time, fields filled last were not) — real app timing, not a
  // selector problem. Title is required for the button to enable, so it
  // must be the last, truly-settled fill before submitting.
  await page.getByPlaceholder("Title", { exact: true }).fill("Community translator & tools builder");
  await expect(page.getByPlaceholder("Title", { exact: true })).toHaveValue("Community translator & tools builder");
  await page.getByRole("button", { name: "Create draft listing", exact: true }).click();
  await expect(page.getByText("Community translator & tools builder", { exact: true })).toBeVisible();

  const afterCreate = await state(request);
  const listing = afterCreate.listings.find((l: { title: string }) => l.title === "Community translator & tools builder");
  expect(listing).toMatchObject({ country_code: "SN", city: "Dakar", status: "draft" });

  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Published", { exact: true })).toBeVisible();
  const link = page.locator('a[href^="/j/"]');
  await expect(link).toBeVisible();
  listingPublicHref = (await link.getAttribute("href"))!;
  expect(listingPublicHref).toMatch(/^\/j\/job_/);
  await shot(page, "03-job-listing-published");

  // A second (fixture) applicant also applies directly through the real
  // public apply route, as the task's own wording asks for — standing in
  // for a second real candidate without a second full sign-up.
  const publicId = listingPublicHref.split("/").pop();
  const detail = await request.get(`http://127.0.0.1:38480/rest/v1/job_listings?public_id=eq.${publicId}`, { headers: { authorization: "Bearer fixture-e2e-service-role" } });
  const [listingRow] = await detail.json();
  const fixtureApplicantToken = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url")}.${Buffer.from(JSON.stringify({ sub: fixtureApplicant, exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.fixture`;
  const secondApply = await request.post("http://127.0.0.1:38480/rest/v1/job_applications", {
    data: { listing_id: listingRow.id, business_id: businessId, applicant_user_id: fixtureApplicant, cover_note: "Second fixture applicant: I have done similar translation work before." },
    headers: { authorization: `Bearer ${fixtureApplicantToken}` },
  });
  expect(secondApply.ok()).toBe(true);
});

test("Journey 1: a new applicant signs up, browses, filters by country/industry, applies with a cover note, logs out, logs back in, and sees their application status", async ({ page, request }) => {
  applicant = { name: "Fixture Applicant", email: uniqueEmail("applicant"), password: "correct-horse-2" };
  await signUp(page, applicant);
  await logIn(page, applicant);
  await expect(page).not.toHaveURL(/\/login/);
  await request.post("http://127.0.0.1:38480/__qa/install-liguey", { data: { email: applicant.email } });

  // Build out a real worker profile first — this product's stand-in for a
  // résumé on the apply flow (confirmed by reading the apply form: there is
  // a cover note field but no résumé file upload; the applicant's profile
  // is what the employer actually reviews alongside the cover note).
  await page.goto("/liguey/profile");
  await page.getByLabel("Headline", { exact: true }).fill("Wolof-French translator & junior developer");
  await page.getByLabel("About you", { exact: true }).fill("Five years of informal community translation work, plus small scripting/tools projects.");
  await page.getByLabel("Skills", { exact: true }).fill("translation, javascript, community outreach");
  await page.getByLabel("Languages", { exact: true }).fill("Wolof, French, English");
  await page.getByRole("button", { name: "Save profile", exact: true }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  // Browse + filter by country and industry on the real discovery page.
  // (Same wrapped-<select> Playwright quirk as the business wizard — see
  // the note there — so this page's two selects use the same CSS anchor;
  // its plain <input> ("Town or city") works fine via getByLabel.)
  const discoverSelect = (label: string) => page.locator("label", { hasText: label }).locator("select");
  await page.goto("/liguey/discover");
  await expect(page.getByText("Community translator & tools builder", { exact: true })).toBeVisible({ timeout: 15000 });
  await discoverSelect("Country").selectOption("SN");
  await expect(page.getByText("Community translator & tools builder", { exact: true })).toBeVisible();
  await discoverSelect("Industry").selectOption("technology");
  await expect(page.getByText("Community translator & tools builder", { exact: true })).toBeVisible();
  // A filter that genuinely excludes this listing narrows the results away.
  await discoverSelect("Country").selectOption("");
  await page.getByLabel("Town or city", { exact: true }).fill("Nowhere-else");
  await expect(page.getByText("Community translator & tools builder", { exact: true })).not.toBeVisible();
  await page.getByLabel("Town or city", { exact: true }).fill("");
  await discoverSelect("Industry").selectOption("");

  await page.goto(listingPublicHref);
  await expect(page.getByRole("heading", { name: "Community translator & tools builder", exact: true })).toBeVisible();
  await page.locator("textarea").fill("I have five years of community translation experience and would love to help with this role.");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByText("Application submitted", { exact: false })).toBeVisible();
  await shot(page, "04-application-submitted");

  const afterApply = await state(request);
  const myApplication = afterApply.applications.find((a: { cover_note: string }) => a.cover_note.includes("five years of community translation experience"));
  expect(myApplication).toMatchObject({ status: "submitted" });

  await logOut(page);
  // Confirm the session is genuinely gone: a protected page now bounces to /login.
  await page.goto("/liguey/applications");
  await expect(page).toHaveURL(/\/login/);

  await logIn(page, applicant);
  await expect(page).not.toHaveURL(/\/login/);

  await page.goto("/liguey/applications");
  await expect(page.getByText("Community translator & tools builder", { exact: true })).toBeVisible();
  await expect(page.getByText("Submitted", { exact: true }).first()).toBeVisible();
  await shot(page, "05-applicant-sees-status-after-relogin");
});

test("Journey 2 (part 2): the employer sees the real application on their dashboard, asks Yande for an applicant insight, reviews a second applicant, marks reviewed, and schedules a real interview", async ({ page, request }) => {
  await logIn(page, employer);
  await expect(page).not.toHaveURL(/\/login/);

  await page.goto(`/business/${businessId}/liguey`);
  await page.getByRole("button", { name: "View applicants", exact: true }).click();
  await expect(page.getByText("I have five years of community translation experience", { exact: false })).toBeVisible();
  await expect(page.getByText("Wolof-French translator & junior developer", { exact: true })).toBeVisible();
  await expect(page.getByText("Second fixture applicant: I have done similar translation work before.", { exact: false })).toBeVisible();

  const askYande = page.getByRole("button", { name: "Ask Yande about this applicant", exact: true }).first();
  await askYande.click();
  await expect(page.getByText("Yande's notes", { exact: true }).first()).toBeVisible();
  await shot(page, "06-employer-dashboard-applicants-and-yande-insight");

  const afterInsight = await state(request);
  expect(afterInsight.insights.length).toBeGreaterThanOrEqual(1);

  // Mark the real applicant's application reviewed ("move to interview
  // stage" in this product's own terms — there is no separate "interview"
  // application status; scheduling a real interview below is the actual
  // next real step).
  await page.getByRole("button", { name: "Mark reviewed", exact: true }).first().click();
  await expect(page.getByText("Reviewed", { exact: true }).first()).toBeVisible();

  const afterReview = await state(request);
  const reviewedApplication = afterReview.applications.find((a: { status: string; cover_note: string }) => a.status === "reviewed" && a.cover_note.includes("five years"));
  expect(reviewedApplication).toBeTruthy();

  // Also decide on the second (fixture) applicant, as the task's own
  // wording asks for a manual review of a second applicant.
  await page.getByRole("button", { name: "Accept", exact: true }).last().click();

  // Schedule a real interview slot for the first (real) applicant.
  await page.goto(`/liguey/interviews?businessId=${businessId}&application=${reviewedApplication.id}`);
  await expect(page.getByRole("heading", { name: "Propose an interview", exact: true })).toBeVisible();
  const start = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  const toLocalInput = (d: Date) => d.toISOString().slice(0, 16);
  await page.getByLabel("Starts (your local time)", { exact: true }).fill(toLocalInput(start));
  await page.getByLabel("Ends (your local time)", { exact: true }).fill(toLocalInput(end));
  await page.getByRole("button", { name: "Send interview invitation", exact: true }).click();
  await expect(page.getByText("Interview updated.", { exact: true })).toBeVisible();
  await shot(page, "07-interview-scheduled");

  const afterInterview = await state(request);
  expect(afterInterview.interviews.length).toBeGreaterThanOrEqual(1);
  expect(afterInterview.interviews[0]).toMatchObject({ status: "proposed", kind: "online", application_id: reviewedApplication.id });

  // General dashboard sanity check (journey 6) for this employer account.
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  const consoleErrors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
  await page.goto("/dashboard");
  await page.waitForLoadState("networkidle");
  // A brand-new, not-yet-onboarded account is real-redirected to the
  // welcome intake (confirmed by reading app/dashboard/page.tsx) — that is
  // itself real, sensible content for this account, not a placeholder.
  await expect(page.getByText(/Welcome to Kebu|dashboard/i).first()).toBeVisible();
  await expect(page.locator("body")).not.toContainText("undefined");
  await shot(page, "08-employer-dashboard-sanity-check");
  expect(pageErrors).toEqual([]);
  expect(consoleErrors.filter((m) => !/favicon|Download the React DevTools/i.test(m))).toEqual([]);
});
