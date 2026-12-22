/**
 * Builder "3D space" block + inspector in Chrome via the dev-only space-fixture
 * (same components Builder mounts; no DB). Covers authoring a space without
 * code: layout and light edits re-render, "Use this view" saves a camera,
 * GLB/JSON export, presets, and the text fallback.
 */
import { test, expect, type Page } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/space-fixture`;

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(8000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="space"');
  } catch { return false; }
}
const ready = (page: Page) => expect(page.getByTestId("space-stage")).toHaveAttribute("data-ready", "true", { timeout: 120_000 });
const shot = (page: Page) => page.getByTestId("space-stage").locator("canvas").screenshot();
const json = async (page: Page) => JSON.parse((await page.getByTestId("space-json").textContent()) ?? "{}");

test.describe("Builder 3D space block", () => {
  test.beforeAll(async () => { if (!(await served())) test.skip(true, `space fixture not served at ${BASE_URL}`); });
  test.slow();

  test("authoring: layout, light, camera and chapters are edits, not code", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await ready(page);
    await page.waitForTimeout(800);
    const before = await shot(page);

    // Removing row 3 would orphan the Contact chapter's marker: the edit is refused with a reason.
    await page.getByLabel("Seat rows").fill("2");
    await expect(page.getByTestId("space-inspector").getByRole("alert")).toContainText("console-3d");
    expect((await json(page)).layout.rows).toBe(3);

    await page.getByLabel("Windows per side").fill("8");
    await expect.poll(async () => (await json(page)).layout.windowsPerSide).toBe(8);
    await page.getByTestId("space-inspector").getByLabel("Time of day").selectOption("night");
    await ready(page);
    await page.waitForTimeout(1200);
    expect(Buffer.compare(before, await shot(page))).not.toBe(0);

    await page.getByLabel("Chapter 1 heading").fill("Boarding now");
    await expect(page.locator(".kebu-space-console h3")).toHaveText("Boarding now");

    const cam0 = (await json(page)).stops[0].camera;
    await page.getByRole("button", { name: "Next →" }).focus();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(1500);
    await page.getByRole("button", { name: /Use this view for “Cabin”/ }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved the camera" })).toBeVisible();
    const cam1 = (await json(page)).stops[0].camera;
    expect(cam1.position).toEqual(cam0.position);
    expect(cam1.target).not.toEqual(cam0.target);

    await page.getByRole("button", { name: "Add chapter" }).click();
    await expect(page.getByRole("navigation", { name: /stops/ }).getByRole("button")).toHaveCount(6);
    await page.getByRole("button", { name: "+ box" }).click();
    await expect.poll(async () => (await json(page)).objects.length).toBe(1);
    expect(errors).toEqual([]);
  });

  test("an animated object actually moves in the live scene, and Stop removes it again", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await ready(page);
    await page.waitForTimeout(500);

    await page.getByRole("button", { name: "+ box" }).click();
    await expect.poll(async () => (await json(page)).objects.length).toBe(1);

    const spin = page.getByTestId("space-inspector").getByRole("button", { name: "Spin" });
    await spin.click();
    const saved = await json(page);
    expect(saved.objects[0].animation).toEqual([
      { timeMs: 0, rotationY: 0, easing: "linear" },
      { timeMs: 4000, rotationY: 360, easing: "linear" },
    ]);

    // Hold the camera still (no chapter change) and sample the same still frame
    // twice, far enough apart to land on a different point of the spin — the
    // only thing that can change the pixels here is the animated object itself.
    await page.waitForTimeout(600);
    const first = await shot(page);
    await page.waitForTimeout(900);
    const second = await shot(page);
    expect(Buffer.compare(first, second)).not.toBe(0);

    await page.getByTestId("space-inspector").getByRole("button", { name: "Stop" }).click();
    await expect.poll(async () => (await json(page)).objects[0].animation).toBeUndefined();
  });

  test("exports GLB for Blender and JSON; imports JSON back; presets switch the business", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(FIXTURE, { waitUntil: "networkidle" });
    await ready(page);
    const [glb] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download GLB (Blender)" }).click()]);
    expect(glb.suggestedFilename()).toBe("k-direction-kd001-cabin.glb");
    const bytes = await (await import("node:fs/promises")).readFile((await glb.path())!);
    expect(bytes.subarray(0, 4).toString("latin1")).toBe("glTF");
    expect(bytes.length).toBeGreaterThan(50_000);

    const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download space (JSON)" }).click()]);
    const saved = JSON.parse(await (await import("node:fs/promises")).readFile((await file.path())!, "utf8"));
    expect(saved.name).toBe("K-Direction KD001 cabin");

    page.once("dialog", (d) => d.accept());
    await page.getByLabel("Space preset").selectOption("restaurant");
    await expect.poll(async () => (await json(page)).layout.kind).toBe("room");
    await ready(page);
    await expect(page.getByRole("navigation", { name: /stops/ }).getByRole("button", { name: "Counter" })).toBeVisible();

    await page.getByLabel("Import space file").setInputFiles({ name: "cabin.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(saved)) });
    await expect.poll(async () => (await json(page)).layout.kind).toBe("aircraft");
    await page.getByLabel("Import space file").setInputFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from("{\"version\":2}") });
    await expect(page.getByTestId("space-inspector").getByRole("alert")).toContainText("version");
    expect((await json(page)).layout.kind).toBe("aircraft");
  });

  for (const v of [{ w: 820, h: 1180 }, { w: 390, h: 844 }]) {
    test(`chapters, markers and text view at ${v.w}px`, async ({ page }) => {
      await page.setViewportSize({ width: v.w, height: v.h });
      await page.goto(FIXTURE, { waitUntil: "networkidle" });
      await ready(page);
      const nav = page.getByRole("navigation", { name: /stops/ });
      await nav.getByRole("button", { name: "Artists" }).click();
      await expect(page.locator(".kebu-space-console h3")).toHaveText("May Lècor");
      await expect(page.locator(".kebu-space-spot[title='Seat 1A: May Lècor']")).toHaveAttribute("data-visible", "true", { timeout: 20_000 });
      for (const name of ["Cabin", "Contact"]) {
        const box = (await nav.getByRole("button", { name }).boundingBox())!;
        const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.textContent, { x: box.x + box.width / 2, y: box.y + box.height / 2 });
        expect(hit, name).toBe(name);
      }
      await page.getByRole("button", { name: "Text view" }).click();
      await expect(page.getByRole("heading", { name: "Get in touch" })).toBeVisible();
      await expect(page.getByRole("link", { name: /Contact the team/ })).toHaveAttribute("href", "https://www.k-direction.com/contact");
    });
  }
});
