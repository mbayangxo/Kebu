/**
 * Creative asset quality-review queue (/studio/assets/review), in Chrome against the
 * real page. The route has no middleware auth gate of its own — the real authorization
 * boundary is the database RPC behind the API this stubs — so this exercises the real
 * page/markup/interaction against a stubbed /api/studio/creative-assets/review.
 */
import { test, expect } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const PAGE_URL = `${BASE_URL}/studio/assets/review`;

async function served() {
  try {
    const res = await fetch(PAGE_URL, { signal: AbortSignal.timeout(5000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes("Creative asset review");
  } catch {
    return false;
  }
}

test.describe("Creative asset quality review", () => {
  test.beforeAll(async () => {
    if (!(await served())) test.skip(true, `Review queue not served at ${PAGE_URL}`);
  });

  test("shows an empty state when nothing is pending", async ({ page }) => {
    await page.route("**/api/studio/creative-assets/review", (route) => route.fulfill({ json: { items: [] } }));
    await page.goto(PAGE_URL, { waitUntil: "networkidle" });
    await expect(page.getByText("Nothing is awaiting review right now.")).toBeVisible();
  });

  test("approves a pending submission and removes it from the queue", async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    let approved = false;
    await page.route("**/api/studio/creative-assets/review", (route) =>
      route.fulfill({
        json: {
          items: approved
            ? []
            : [{
                id: "a1", slug: "stall", kind: "model", name: "Market stall 3D model",
                description: "A low-poly market stall.", fileUrl: "https://files.example/stall.glb",
                previewUrl: null, licenseNote: "Free to use in your Kebu designs.", createdAt: "2026-12-21T00:00:00Z",
              }],
        },
      }),
    );
    await page.route("**/api/studio/creative-assets/review/a1", async (route) => {
      const body = JSON.parse(route.request().postData() ?? "{}");
      expect(body.action).toBe("approve");
      approved = true;
      await route.fulfill({ json: { ok: true, item: { id: "a1", status: "published" } } });
    });

    await page.goto(PAGE_URL, { waitUntil: "networkidle" });
    await expect(page.getByRole("heading", { name: "Market stall 3D model" })).toBeVisible();
    await expect(page.getByRole("link", { name: "https://files.example/stall.glb" })).toHaveAttribute("href", "https://files.example/stall.glb");

    await page.getByRole("button", { name: "Save decision for Market stall 3D model" }).click();
    await expect(page.getByRole("status")).toContainText("Approved");
    await expect(page.getByRole("heading", { name: "Market stall 3D model" })).toHaveCount(0);
    expect(consoleErrors, `Console errors: ${consoleErrors.join("; ")}`).toHaveLength(0);
  });

  test("requires a reason before submitting a rejection", async ({ page }) => {
    await page.route("**/api/studio/creative-assets/review", (route) =>
      route.fulfill({
        json: {
          items: [{
            id: "a2", slug: "garden", kind: "environment", name: "Garden environment",
            description: null, fileUrl: "https://files.example/garden.glb",
            previewUrl: null, licenseNote: "Free to use in your Kebu designs.", createdAt: "2026-12-21T00:00:00Z",
          }],
        },
      }),
    );
    let called = false;
    await page.route("**/api/studio/creative-assets/review/a2", (route) => {
      called = true;
      return route.fulfill({ json: { ok: true, item: { id: "a2", status: "rejected" } } });
    });

    await page.goto(PAGE_URL, { waitUntil: "networkidle" });
    await page.getByLabel(/Decision/).selectOption("reject");
    await page.getByRole("button", { name: "Save decision for Garden environment" }).click();
    await expect(page.getByRole("status")).toContainText("reason is required");
    expect(called).toBe(false);
  });
});
