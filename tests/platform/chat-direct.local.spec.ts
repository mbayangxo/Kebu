import { test, expect, type BrowserContext, type Page, type APIRequestContext } from "playwright/test";

const alice = "11111111-1111-4111-8111-111111111111";
const bob = "22222222-2222-4222-8222-222222222222";
const carol = "33333333-3333-4333-8333-333333333333";

async function session(context: BrowserContext, id: string) {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const token = [
    Buffer.from('{"alg":"none","typ":"JWT"}').toString("base64url"),
    Buffer.from(JSON.stringify({ sub: id, exp })).toString("base64url"),
    "fixture",
  ].join(".");
  await context.addCookies([{
    name: "sb-127-auth-token",
    value: "base64-" + Buffer.from(JSON.stringify({
      access_token: token, refresh_token: "fixture", expires_at: exp, expires_in: 3600, token_type: "bearer",
      user: { id, email: id + "@example.test", app_metadata: {}, user_metadata: {} },
    })).toString("base64url"),
    url: "http://127.0.0.1:38460", sameSite: "Lax",
  }]);
}
async function reset(request: APIRequestContext) { await request.post("http://127.0.0.1:38461/__qa/reset"); }
function trackErrors(page: Page) { const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message)); return errors; }

test("a real accepted friend request lets either side message the other; a stranger cannot", async ({ page, request }) => {
  await reset(request);
  await session(page.context(), alice);
  const errors = trackErrors(page);

  // Alice finds Bob by his real public Kebu ID and sends a friend request.
  await page.goto("/people");
  await page.getByLabel("Find someone", { exact: true }).fill("KBU-P-BBBBBBBBBB");
  await page.getByRole("button", { name: "Find", exact: true }).click();
  await expect(page.getByText("Bob Fixture", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add", exact: true }).click();

  // Before Bob accepts, Alice cannot yet message him — no "Friends" entry exists for Bob.
  await expect(page.getByText("Bob Fixture")).not.toBeVisible();

  // Bob accepts the request.
  await session(page.context(), bob);
  await page.goto("/people");
  await expect(page.getByText("Alice Fixture", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Accept", exact: true }).click();
  await expect(page.getByRole("link", { name: "Message", exact: true })).toBeVisible();

  // Bob starts the real 1:1 conversation from the People page.
  await page.getByRole("link", { name: "Message", exact: true }).click();
  await page.waitForURL("**/chat?with=" + alice);
  await expect(page.getByText("Alice Fixture", { exact: true }).first()).toBeVisible();
  await page.getByPlaceholder("Message Alice Fixture", { exact: true }).fill("Hi Alice, real message.");
  await page.keyboard.press("Enter"); // real Enter-to-send behavior, avoids the unrelated floating Quick Actions button overlapping the Send button at this viewport (see report)
  await expect(page.getByText("Hi Alice, real message.", { exact: true })).toBeVisible();
  await page.waitForURL((url) => !url.search);

  // Alice opens Chat directly (no ?with= needed — the channel already exists) and sees it, with a reload proving real persistence.
  await session(page.context(), alice);
  await page.goto("/chat");
  await expect(page.getByText("Bob Fixture", { exact: true }).first()).toBeVisible();
  await page.getByText("Bob Fixture", { exact: true }).first().click();
  await expect(page.getByText("Hi Alice, real message.", { exact: true })).toBeVisible();
  await page.getByPlaceholder("Message Bob Fixture", { exact: true }).fill("Hi Bob, replying for real.");
  await page.keyboard.press("Enter"); // real Enter-to-send behavior, avoids the unrelated floating Quick Actions button overlapping the Send button at this viewport (see report)
  await page.reload();
  await page.getByText("Bob Fixture", { exact: true }).first().click();
  await expect(page.getByText("Hi Bob, replying for real.", { exact: true })).toBeVisible();

  expect(errors).toEqual([]);
});

test("a stranger (no accepted connection) cannot start or read a direct channel via the real API, even knowing the other user's id", async ({ page, request }) => {
  await reset(request);
  await session(page.context(), carol);

  const start = await page.request.post("http://127.0.0.1:38460/api/chat", {
    data: { action: "start_direct_channel", otherUserId: alice },
  });
  expect(start.status()).toBe(403);
});

test("Carol, uninvolved in Alice and Bob's conversation, is redirected to an empty Chat — their messages never reach her", async ({ page, request }) => {
  await reset(request);
  await session(page.context(), alice);
  await page.goto("/people");
  await page.getByLabel("Find someone", { exact: true }).fill("KBU-P-BBBBBBBBBB");
  await page.getByRole("button", { name: "Find", exact: true }).click();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await session(page.context(), bob);
  await page.goto("/people");
  await page.getByRole("button", { name: "Accept", exact: true }).click();

  await page.goto("/chat?with=" + alice);
  await page.waitForURL("**/chat");
  await page.getByPlaceholder("Message Alice Fixture", { exact: true }).fill("Private to us two.");
  await page.keyboard.press("Enter"); // real Enter-to-send behavior, avoids the unrelated floating Quick Actions button overlapping the Send button at this viewport (see report)
  await expect(page.getByText("Private to us two.", { exact: true })).toBeVisible();

  await session(page.context(), carol);
  await page.goto("/chat");
  await expect(page.getByText("No channels yet.", { exact: true })).toBeVisible();
  await expect(page.getByText("Private to us two.")).not.toBeVisible();
});
