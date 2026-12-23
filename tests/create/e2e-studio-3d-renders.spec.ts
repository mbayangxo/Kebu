/**
 * Studio's own still-render entry point for a 3D space (/studio/3d-renders),
 * in Chrome against the real page — no middleware auth gate blocks it (same
 * convention as tests/create/e2e-sticker-studio.spec.ts) and the only
 * network call that needs stubbing is the save step (/api/studio/upload);
 * everything else — opening a space, the live WebGL stage, and the render
 * pipeline itself (SpaceRenderPanel, reused unchanged from Builder) — is
 * the real thing. Closes the one named gap on the immersive-space engine's
 * own checklist: stills previously only came from a dev script
 * (scripts/render-space-stills.mjs, a headless-Chromium batch tool with no
 * UI), reachable by no ordinary Studio user. This page is reachable at a
 * direct URL only — deliberately not wired into StudioWorldNav's shared
 * link list or the /studio dashboard, to avoid touching either while other
 * work is active there.
 */
import { test, expect } from "playwright/test";
import { restaurantRoom } from "@/lib/create/immersive-space";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const PAGE_URL = `${BASE_URL}/studio/3d-renders`;

async function served() {
  try {
    const res = await fetch(PAGE_URL, { signal: AbortSignal.timeout(8000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes("Render a still from a 3D space.");
  } catch {
    return false;
  }
}

test.describe("Studio 3D space renders", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `/studio/3d-renders not served at ${PAGE_URL}`); });
  test.slow();

  test("opens a built-in room, renders a still with the real WebGL pipeline, and saves it through Studio's own upload route", async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });

    let uploadedFileType: string | undefined;
    await page.route("**/api/studio/upload", async (route) => {
      // Confirms a REAL image file was posted (not a stub short-circuiting
      // before the render pipeline ran) — the route itself is stubbed only
      // so this test never needs real auth/storage, the same boundary
      // tests/create/e2e-sticker-studio.spec.ts already draws.
      const body = route.request().postDataBuffer();
      uploadedFileType = body && body.length > 1000 ? "real-image-bytes" : "too-small";
      await route.fulfill({ json: { url: "https://example.com/fake-render.webp" } });
    });

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(PAGE_URL, { waitUntil: "networkidle" });

    await page.getByRole("button", { name: "Private aircraft cabin" }).click();
    await page.waitForSelector('[data-testid="space-stage"][data-ready="true"]', { timeout: 120_000 });

    // The render panel is the exact same component Builder's own gallery
    // block uses (SpaceRenderPanel) — not a second, duplicated one.
    await page.getByTestId("space-render").locator("summary").click();
    await page.getByRole("button", { name: "Render", exact: true }).click();
    const item = page.getByTestId("space-render-item");
    await expect(item).toBeVisible({ timeout: 30_000 });
    await expect(item).toContainText("×"); // real dimensions, not a placeholder

    const saveButton = page.getByRole("button", { name: "Save to my Studio uploads" });
    await expect(saveButton).toBeEnabled(); // enabled without a Builder projectId, via onUpload
    await saveButton.click();
    await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
    await expect.poll(() => uploadedFileType).toBe("real-image-bytes");

    expect(consoleErrors, `Console errors: ${consoleErrors.join("; ")}`).toHaveLength(0);
  });

  test("records a flythrough video with the real pipeline and saves it through Studio's own upload route", async ({ page }) => {
    let uploadedFileType: string | undefined;
    await page.route("**/api/studio/upload", async (route) => {
      const body = route.request().postDataBuffer();
      uploadedFileType = body && body.length > 1000 ? "real-video-bytes" : "too-small";
      await route.fulfill({ json: { url: "https://example.com/fake-flythrough.webm" } });
    });

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(PAGE_URL, { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Private aircraft cabin" }).click();
    await page.waitForSelector('[data-testid="space-stage"][data-ready="true"]', { timeout: 120_000 });

    // Same shared SpaceRenderPanel as the still-render test above — the video
    // section is additive to that one component, not a second panel.
    await page.getByTestId("space-video-render").locator("summary").click();
    await page.getByLabel("Video width").fill("320");
    await page.getByLabel("Video height").fill("240");
    await page.getByLabel("Seconds per chapter").fill("0.5");
    await page.getByRole("button", { name: "Record flythrough" }).click();
    await expect(page.getByRole("status")).toHaveText(/Video ready \(/, { timeout: 30_000 });

    const saveButton = page.getByRole("button", { name: "Save to my Studio uploads" });
    await expect(saveButton).toBeEnabled(); // enabled without a Builder projectId, via onUpload
    await saveButton.click();
    await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
    await expect.poll(() => uploadedFileType).toBe("real-video-bytes");
  });

  test("an invalid space file shows a plain-language error instead of a blank failure, for both bad JSON and JSON that fails the real schema", async ({ page }) => {
    await page.goto(PAGE_URL, { waitUntil: "networkidle" });

    await page.getByLabel("Open space file").setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from("not json at all") });
    await expect(page.getByText("That file isn't valid JSON.")).toBeVisible();

    await page.getByLabel("Open space file").setInputFiles({ name: "bad2.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ version: 2 })) });
    await expect(page.getByText(/That file isn't a KEBU 3D space:/)).toBeVisible();

    // Never silently "opened" a broken file — still on the picker, not a stage.
    await expect(page.getByTestId("space-stage")).toHaveCount(0);
  });

  test("opening a real exported space JSON (the same format Builder's own 'Download space (JSON)' produces) works, and 'Open a different space' returns to the picker", async ({ page }) => {
    await page.goto(PAGE_URL, { waitUntil: "networkidle" });

    // A real, valid space exactly as Builder would export it — the actual
    // restaurant preset's own full spec (layout generator, materials,
    // stops and all), not a hand-trimmed fixture that happens to pass.
    const exported = { ...restaurantRoom(), name: "My test room" };

    await page.getByLabel("Open space file").setInputFiles({ name: "my-room.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(exported)) });
    await expect(page.getByText("My test room")).toBeVisible();
    await page.waitForSelector('[data-testid="space-stage"][data-ready="true"]', { timeout: 120_000 });

    await page.getByRole("button", { name: "Open a different space" }).click();
    await expect(page.getByTestId("space-stage")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Private aircraft cabin" })).toBeVisible();
  });
});
