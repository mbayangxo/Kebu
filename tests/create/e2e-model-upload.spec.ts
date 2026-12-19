/**
 * GLB upload control in Chrome (dev-only track fixture). The control only exists
 * when NEXT_PUBLIC_KEBU_MODEL_UPLOADS=enabled, so without the flag this checks it
 * stays hidden. With the flag it checks the upload request and the error path; the
 * server's GLB validation and tenant checks are covered by tests/create/glb-upload.test.ts.
 */
import { readFileSync } from "node:fs";
import { test, expect } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/track-fixture`;
const ENABLED = process.env.NEXT_PUBLIC_KEBU_MODEL_UPLOADS === "enabled";

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(5000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="track"');
  } catch { return false; }
}

test.describe("GLB model upload control", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `Track fixture not served at ${BASE_URL}`); });

  test("is hidden until model uploads are enabled for the environment", async ({ page }) => {
    test.skip(ENABLED, "Flag is enabled in this run");
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await expect(page.getByText("Upload .glb model")).toHaveCount(0);
  });

  test("uploads a GLB as a model asset and surfaces server refusals", async ({ page }) => {
    test.skip(!ENABLED, "Set NEXT_PUBLIC_KEBU_MODEL_UPLOADS=enabled for the dev server and this run");
    const seen: string[] = [];
    let refuse = false;
    await page.route("**/api/projects/fixture-project/assets/upload", async (route) => {
      seen.push(route.request().postDataBuffer()?.toString("latin1").match(/name="kind"\r\n\r\n(\w+)/)?.[1] ?? "");
      await route.fulfill(refuse
        ? { status: 400, json: { error: "This isn't a GLB 3D model." } }
        : { json: { url: "https://cdn.example/site-assets/u/p/model-1.glb" } });
    });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    const input = page.getByLabel("Upload .glb model");
    await input.setInputFiles({ name: "cabin.glb", mimeType: "model/gltf-binary", buffer: readFileSync("public/demo/3d/textured-box.glb") });
    await expect(page.locator("[data-model-url]")).toHaveText("https://cdn.example/site-assets/u/p/model-1.glb");
    expect(seen).toEqual(["model"]);
    refuse = true;
    await input.setInputFiles({ name: "photo.glb", mimeType: "model/gltf-binary", buffer: Buffer.from("not a model") });
    await expect(page.getByRole("alert").filter({ hasText: "GLB" })).toHaveText("This isn't a GLB 3D model.");
  });
});
