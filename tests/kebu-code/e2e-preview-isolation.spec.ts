/**
 * Real-browser verification that Kebu Code's preview (lib/kebu-code/preview.ts)
 * actually executes the saved app.js inside the sandboxed iframe (not the
 * old scripts-off layout sketch), that the error/console/ready postMessage
 * protocol genuinely works, and that the sandbox's opaque-origin isolation
 * genuinely blocks same-origin-requiring APIs (localStorage) from inside it
 * — a real, observed security boundary, not an assumed one. Original
 * fixture source only (app/code/demo/preview-fixture); no real
 * customer/app source is used.
 */
import { test, expect, type Page } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/code/demo/preview-fixture`;

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(8000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="kebu-code-preview"');
  } catch { return false; }
}
async function open(page: Page) {
  await page.goto(FIXTURE, { waitUntil: "networkidle" });
  await expect(page.locator('[data-fixture="kebu-code-preview"]')).toBeVisible();
}

test.describe("Kebu Code preview — real, isolated script execution", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `preview fixture not served at ${BASE_URL}`); });

  test("the saved app.js actually runs — a real click updates the DOM inside the sandboxed iframe", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));
    await open(page);
    await page.getByTestId("run-preview").click();
    await expect(page.getByTestId("ready-status")).toHaveText("ready:0");

    const frame = page.frameLocator('iframe[title="Isolated app preview"]');
    await expect(frame.locator("#count")).toHaveText("0");
    await frame.locator("#inc").click();
    await expect(frame.locator("#count")).toHaveText("1");
    await frame.locator("#inc").click();
    await expect(frame.locator("#count")).toHaveText("2");
    expect(pageErrors).toHaveLength(0);
  });

  test("real console output from the user's own app.js reaches the parent via postMessage", async ({ page }) => {
    await open(page);
    await page.getByTestId("run-preview").click();
    await expect(page.getByTestId("ready-status")).toHaveText("ready:0");
    await expect(page.getByTestId("log")).toContainText("fixture app.js running");
  });

  test("a real runtime error thrown by the user's own app.js is captured and shown, not swallowed", async ({ page }) => {
    await open(page);
    await page.getByTestId("with-error").check();
    await page.getByTestId("run-preview").click();
    await expect(page.getByTestId("ready-status")).toHaveText("ready:1");
    const entries = page.getByTestId("log-entry");
    await expect(entries.filter({ hasText: "fixture deliberate error" })).toHaveCount(1);
  });

  test("the sandbox's opaque origin genuinely blocks localStorage from inside the preview — observed, not assumed", async ({ page }) => {
    await open(page);
    await page.getByTestId("run-preview").click();
    await expect(page.getByTestId("ready-status")).toHaveText("ready:0");
    // allow-scripts without allow-same-origin gives the document a unique opaque
    // origin; storage access from inside it must fail with a real SecurityError.
    await expect(page.getByTestId("log")).toContainText("storage:blocked:SecurityError");
    await expect(page.getByTestId("log")).not.toContainText("storage:allowed");
  });

  test("the preview iframe cannot navigate or escape the fixture page", async ({ page }) => {
    await open(page);
    await page.getByTestId("run-preview").click();
    await expect(page.getByTestId("ready-status")).toHaveText("ready:0");
    await page.waitForTimeout(300);
    // No top-level navigation occurred: still the fixture's own URL.
    expect(page.url()).toContain("/code/demo/preview-fixture");
    await expect(page.locator('[data-fixture="kebu-code-preview"]')).toBeVisible();
  });
});
