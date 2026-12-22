/**
 * Emoji & Sticker Studio (/studio/stickers), in Chrome against the real page — it has
 * no middleware auth gate and makes only same-origin fetches, so this stubs
 * /api/studio/sticker-collections at the network layer (same convention as
 * tests/create/e2e-scene-layer-assets.spec.ts) rather than needing a separate dev-only
 * fixture. The sticker spec/renderer, animation presets and export are all real.
 */
import { test, expect } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const PAGE_URL = `${BASE_URL}/studio/stickers`;

async function served() {
  try {
    const res = await fetch(PAGE_URL, { signal: AbortSignal.timeout(5000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes("Emoji &amp; Sticker Studio");
  } catch {
    return false;
  }
}

test.describe("Emoji & Sticker Studio", () => {
  test.beforeAll(async () => {
    if (!(await served())) test.skip(true, `Sticker Studio not served at ${PAGE_URL}`);
  });

  test("builds a character, saves a collection, exports a PNG, and respects reduced motion", async ({ page }) => {
    const collections: { id: string; name: string; items: unknown[] }[] = [];
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("dialog", (dialog) => dialog.accept());

    await page.route("**/api/studio/sticker-collections", async (route) => {
      const method = route.request().method();
      if (method === "GET") {
        await route.fulfill({ json: { collections } });
      } else if (method === "POST") {
        const body = JSON.parse(route.request().postData() ?? "{}");
        const row = { id: "c1", owner_id: "u1", business_id: null, name: body.name, items: body.items ?? [] };
        collections.push(row);
        await route.fulfill({ json: { collection: row } });
      } else {
        await route.fulfill({ status: 405, json: { error: "unexpected method" } });
      }
    });
    await page.route("**/api/studio/sticker-collections/c1", async (route) => {
      const method = route.request().method();
      if (method === "PATCH") {
        const body = JSON.parse(route.request().postData() ?? "{}");
        Object.assign(collections[0]!, body);
        await route.fulfill({ json: { collection: collections[0] } });
      } else if (method === "DELETE") {
        collections.length = 0;
        await route.fulfill({ json: { deleted: true, id: "c1" } });
      } else {
        await route.fulfill({ status: 405, json: { error: "unexpected method" } });
      }
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(PAGE_URL, { waitUntil: "networkidle" });

    const preview = page.locator("svg[role='img'][aria-label='sticker']").first();
    await expect(preview).toBeVisible();
    const defaultSvg = await preview.innerHTML();

    // Changing an expression preset changes the rendered character.
    await page.getByRole("button", { name: "cool" }).click();
    await expect.poll(async () => preview.innerHTML()).not.toBe(defaultSvg);

    // A manual part change (face shape) also changes the render.
    const afterCool = await preview.innerHTML();
    await page.getByLabel("Face shape").selectOption("star");
    await expect.poll(async () => preview.innerHTML()).not.toBe(afterCool);

    // Create a collection (stubbed POST), then add the current sticker to it.
    await page.getByPlaceholder("Collection name").fill("My set");
    await page.getByRole("button", { name: "New collection" }).click();
    await expect(page.getByRole("button", { name: /My set \(0\)/ })).toBeVisible();

    await page.getByRole("button", { name: "Add to collection" }).click();
    await expect(page.getByRole("button", { name: /My set \(1\)/ })).toBeVisible();
    await expect(page.getByText("Nothing in this collection yet.")).toHaveCount(0);

    // Save (stubbed PATCH) confirms via the status note.
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Collection saved.");

    // Export PNG triggers a real browser download from the real canvas/export code.
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export PNG" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("sticker.png");

    // An animated reaction applies its CSS class, but under reduced motion the page's
    // own @media (prefers-reduced-motion: no-preference) wrapper keeps it static.
    await page.getByLabel("Animated reaction").selectOption("bounce");
    const animated = page.locator(".kebu-sticker-anim-bounce");
    await expect(animated).toHaveCount(1);
    await page.emulateMedia({ reducedMotion: "reduce" });
    const duration = await animated.evaluate((el) => getComputedStyle(el).animationDuration);
    expect(duration === "0s" || duration === "").toBeTruthy();
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const activeDuration = await animated.evaluate((el) => getComputedStyle(el).animationDuration);
    expect(activeDuration).not.toBe("0s");

    // Delete the collection (stubbed DELETE), confirmed via the dialog handler above.
    await page.getByRole("button", { name: "Delete collection" }).click();
    await expect(page.getByRole("button", { name: /My set/ })).toHaveCount(0);

    expect(consoleErrors, `Console errors: ${consoleErrors.join("; ")}`).toHaveLength(0);
  });

  test("publishes to the marketplace by uploading the real PNG and handing off to the Sell form pre-filled", async ({ page }) => {
    await page.route("**/api/studio/sticker-collections", (route) => route.fulfill({ json: { collections: [] } }));

    let uploadedBytesLength: number | null = null;
    await page.route("**/api/studio/upload", async (route) => {
      const buffer = route.request().postDataBuffer();
      uploadedBytesLength = buffer?.length ?? 0;
      await route.fulfill({
        json: { url: "https://cdn.kebu.test/stickers/abc.png", path: "u1/studio/misc/abc.png", kind: "image", mime: "image/png", uploadId: "upload-1" },
      });
    });
    // The destination page's own fetches, so landing there after the hand-off is clean.
    await page.route("**/api/studio/creative-assets/developer", (route) => route.fulfill({ json: { profile: null, items: [] } }));
    await page.route("**/api/developer/payout-settings", (route) => route.fulfill({ json: { settings: null, liveDisbursement: null } }));
    await page.route("**/api/developer/payouts", (route) => route.fulfill({ json: { items: [], earnings: null } }));

    await page.goto(PAGE_URL, { waitUntil: "networkidle" });
    await page.getByPlaceholder("Label (optional)").fill("Happy wave");
    await page.getByRole("button", { name: "Publish to marketplace" }).click();

    await page.waitForURL(/\/studio\/assets\/sell\?/);
    expect(uploadedBytesLength).not.toBeNull();
    expect(uploadedBytesLength!).toBeGreaterThan(0); // a real rasterized PNG was uploaded, not an empty body

    const url = new URL(page.url());
    expect(url.searchParams.get("kind")).toBe("sticker");
    expect(url.searchParams.get("fileUrl")).toBe("https://cdn.kebu.test/stickers/abc.png");
    expect(url.searchParams.get("name")).toBe("Happy wave");

    // The Sell form is genuinely pre-filled from those params, not just a URL with no effect.
    await expect(page.getByLabel("Kind")).toHaveValue("sticker");
    await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Happy wave");
    await expect(page.getByLabel("File URL")).toHaveValue("https://cdn.kebu.test/stickers/abc.png");
  });

  test("renders usably on a phone-width viewport", async ({ page }) => {
    await page.route("**/api/studio/sticker-collections", (route) => route.fulfill({ json: { collections: [] } }));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE_URL, { waitUntil: "networkidle" });
    await expect(page.locator("svg[role='img'][aria-label='sticker']").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Export PNG" })).toBeVisible();
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollWidth).toBeLessThanOrEqual(391); // no horizontal overflow
  });
});
