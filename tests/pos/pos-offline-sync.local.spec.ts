import { test, expect, type BrowserContext } from "playwright/test";

const ids = JSON.parse(process.env.KEBU_POS_FIXTURE_IDS ?? "{}") as {
  business: string;
  project: string;
  cashier: string;
  soap: string;
  deviceToken: string;
};

const BASE = "http://127.0.0.1:38450";

/** Same fixture-session shape as tests/platform/liguey.local.spec.ts — a
 * fake-but-correctly-shaped Supabase session cookie @supabase/ssr accepts. */
async function session(context: BrowserContext, id: string) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = [
    Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url"),
    Buffer.from(JSON.stringify({ sub: id, exp })).toString("base64url"),
    "fixture",
  ].join(".");
  await context.addCookies([
    {
      name: "sb-127-auth-token",
      value:
        "base64-" +
        Buffer.from(
          JSON.stringify({
            access_token: token,
            refresh_token: "fixture",
            expires_at: exp,
            expires_in: 3600,
            token_type: "bearer",
            user: { id, email: id + "@example.test", app_metadata: {}, user_metadata: {} },
          }),
        ).toString("base64url"),
      url: BASE,
      sameSite: "Lax",
    },
  ]);
}

/** The device cookie real enrollment sets — httpOnly, same shape as
 * lib/pos/device.ts's posDeviceCookieName. */
async function enrollDevice(context: BrowserContext) {
  await context.addCookies([
    {
      name: `pos-device-${ids.business}`,
      value: ids.deviceToken,
      url: BASE,
      httpOnly: true,
      sameSite: "Strict",
    },
  ]);
}

test("a real offline cash sale queues locally, then syncs for real on reconnect without duplicating", async ({ page, context }) => {
  await session(context, ids.cashier);
  await enrollDevice(context);

  await page.goto(`/pos/${ids.business}`);
  await expect(page.getByRole("heading", { name: "Kebu POS" })).toBeVisible();
  // Turbopack dev-server cold compiles the catalog API route on first hit —
  // generous timeout here only, not a sign of real-world latency.
  await expect(page.getByText("Fixture Soap Bar")).toBeVisible({ timeout: 20000 });
  await expect(page.getByText("Online", { exact: true })).toBeVisible();

  // Go genuinely offline — real network emulation, not a mock.
  await context.setOffline(true);
  await expect(page.getByText("Offline", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: /Fixture Soap Bar/ }).click();
  await expect(page.getByText("1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Charge cash" }).click();

  await expect(page.getByText(/Offline — sale queued/)).toBeVisible();
  await expect(page.getByText("1 queued — sync now")).toBeVisible();

  // Real reconnect — Playwright's own emulation fires the browser's native
  // online/offline events, which is what lib/pos/sync.ts listens for.
  await context.setOffline(false);
  await expect(page.getByText("Synced 1 queued sale.")).toBeVisible({ timeout: 15000 });
  await expect(page.getByText("1 queued — sync now")).not.toBeVisible();

  // A second sync pass (nothing left queued) must not resend/duplicate the sale.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Kebu POS" })).toBeVisible();
  await expect(page.getByText(/queued — sync now/)).not.toBeVisible();
});
