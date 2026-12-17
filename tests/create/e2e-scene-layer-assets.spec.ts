/**
 * Scene layer → shared library → Cutout Studio, in Chrome via the dev-only
 * track fixture. The project asset API is stubbed at the network layer; the
 * editor, picker, cutout engine and saved scene data are all real.
 */
import { test, expect } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/track-fixture`;
const LIBRARY = "/templates/maylecor/may-figure.png";
const SAVED = "/templates/maylecor/logo-small.png";

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(5000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="track"');
  } catch { return false; }
}

test.describe("scene layers use the shared asset library", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `Track fixture not served at ${BASE_URL}`); });

  test("picks a library photo, cuts out a new one, and both reach the saved scene layer", async ({ page }) => {
    let uploaded: { type: string; size: number } | null = null;
    await page.route("**/api/projects/fixture-project/assets", (route) => route.fulfill({
      json: { assets: [
        { id: "a1", url: LIBRARY, kind: "image", alt: "May figure", created_at: "2026-12-16" },
        { id: "a2", url: "/x.mp4", kind: "video", alt: "Film", created_at: "2026-12-16" },
      ] },
    }));
    await page.route("**/api/projects/fixture-project/assets/upload", async (route) => {
      const body = route.request().postDataBuffer();
      uploaded = { type: route.request().headers()["content-type"] ?? "", size: body?.length ?? 0 };
      await route.fulfill({ json: { url: SAVED } });
    });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await page.getByText(/Layer timeline/).click();
    await page.getByRole("button", { name: "+ image" }).click();

    await page.getByRole("button", { name: "Choose from library" }).click();
    const library = page.getByRole("group", { name: "Cutout library" });
    await expect(library.getByRole("button")).toHaveCount(1); // videos are filtered out
    await library.getByRole("button", { name: "Use May figure" }).click();
    await expect(page.locator("[data-tracks]")).toContainText(LIBRARY);
    await expect(page.locator(`.ks-shot-preview img[src="${LIBRARY}"]`)).toBeVisible();

    await page.getByRole("button", { name: "Cut out this photo" }).click();
    const dialog = page.getByRole("dialog", { name: "Cut out a photo" });
    await expect(dialog.locator("canvas")).toBeVisible();
    await dialog.getByRole("button", { name: "Save cutout" }).click();
    await expect(dialog).toBeHidden();
    expect(uploaded).not.toBeNull();
    expect(uploaded!.type).toContain("multipart/form-data");
    expect(uploaded!.size).toBeGreaterThan(1000);
    await expect(page.locator("[data-tracks]")).toContainText(SAVED);
  });
});
