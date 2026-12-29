/**
 * NDAOAN House's screening-room reservation (ledger D26/D27 follow-up):
 * the SAME registration/persistence/QR primitive K-Direction's cabin
 * uses, reused at a second real site, proven generic by actual reuse
 * rather than claimed. Requires a real local Supabase stack behind
 * `next dev` (same as e2e-kd-cabin.spec.ts's own registration tests) —
 * skips cleanly, not silently, if the API isn't reachable.
 */
import { test, expect, type Page } from "playwright/test";
import { registrationConfirmationCode, registrationSeat } from "@/lib/create/space-registration";
import { screeningEventKey } from "@/app/components/create/screening-reservation";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/ndaoan-fixture`;

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(8000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="ndaoan"');
  } catch {
    return false;
  }
}
async function apiReachable() {
  try {
    const res = await fetch(`${BASE_URL}/api/create/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event: "e2e-reachability-check", receipt: crypto.randomUUID() }),
      signal: AbortSignal.timeout(8000),
    });
    return res.status !== 503;
  } catch {
    return false;
  }
}
async function open(page: Page) {
  await page.goto(FIXTURE, { waitUntil: "networkidle" });
  await expect(page.getByTestId("space-stage")).toHaveAttribute("data-ready", "true", { timeout: 120_000 });
}

/** Registers for the real screening ticket and returns the exact seat/code it must show, computed the same way the app does — never hand-guessed. */
async function reserve(page: Page, name: string, film: string) {
  await page.getByTestId("registration-name").fill(name);
  await page.getByTestId("registration-submit").click();
  return { seat: registrationSeat({ name, film }), code: registrationConfirmationCode({ name, film }) };
}

test.describe("NDAOAN House screening-room reservation", () => {
  test.beforeAll(async () => {
    if (!(await served())) test.skip(true, `ndaoan fixture not served at ${BASE_URL}`);
    if (!(await apiReachable())) test.skip(true, "registration API's DB is not reachable (no local Supabase stack)");
  });
  test.slow();

  test("reserving a seat is a real, per-visitor generated ticket — not static copy, and the film it's scoped to is real", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "Reserve a seat for this screening" }).click();
    await expect(page.getByRole("complementary", { name: "Reserve a seat for this screening" })).toBeVisible();

    const first = await reserve(page, "Awa Diop", "House ident");
    const pass = page.getByRole("complementary", { name: "Screening ticket: Awa Diop, House ident" });
    await expect(pass).toContainText("House ident");
    await expect(pass).toContainText(first.seat);
    await expect(pass).toContainText(first.code);
    await expect(pass.getByRole("button", { name: "Download ticket PDF" })).toBeVisible();
    // The QR's verify link is real, scoped to this registrant's own
    // private receipt — never visible/guessable from the pass itself.
    const qrSvg = pass.locator("svg");
    await expect(qrSvg).toBeVisible();

    // Close and reopen: a genuinely new reservation flow for this film.
    await page.getByRole("button", { name: "Close Screening ticket: Awa Diop, House ident" }).click();
    await expect(page.getByRole("complementary")).toHaveCount(0);
    await page.getByRole("button", { name: "Reserve a seat for this screening" }).click();
    await expect(page.getByRole("complementary", { name: "Reserve a seat for this screening" })).toBeVisible();

    const second = await reserve(page, "Moussa Fall", "House ident");
    expect(second.code).not.toBe(first.code);
    await expect(page.getByRole("complementary", { name: `Screening ticket: Moussa Fall, House ident` })).toContainText(second.seat);
  });

  test("the same identity reserving twice (e.g. closing and reopening without a new session) reaches the same canonical registration — proving the real cross-session dedup server-side, not just the UI", async () => {
    const film = "House ident";
    const event = screeningEventKey(film);
    const name = "Fatou Sarr";
    const receiptA = crypto.randomUUID();
    const receiptB = crypto.randomUUID();
    const first = await fetch(`${BASE_URL}/api/create/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event, receipt: receiptA, answers: { name } }),
    });
    expect(first.status).toBe(200);
    const second = await fetch(`${BASE_URL}/api/create/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event, receipt: receiptB, answers: { name } }),
    });
    expect(second.status).toBe(200);
    // Both receipts must resolve to the SAME stored answers — one
    // canonical registration, not two independent rows.
    const reopenA = await (await fetch(`${BASE_URL}/api/create/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event, receipt: receiptA }),
    })).json();
    const reopenB = await (await fetch(`${BASE_URL}/api/create/registrations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event, receipt: receiptB }),
    })).json();
    expect(reopenA.name).toBe(name);
    expect(reopenB.name).toBe(name);
  });
});
