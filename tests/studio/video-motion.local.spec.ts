/**
 * Video Studio transitions and camera moves in the real editor (local only).
 * The project API is stubbed in the browser so no database is needed; the editor,
 * inspector, preview and save payload are real. Run against `next dev` started
 * with placeholder NEXT_PUBLIC_SUPABASE_URL/ANON_KEY (no network calls are made).
 */
import { readFileSync } from "node:fs";
import { test, expect, type Page } from "playwright/test";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const ID = "11111111-1111-4111-8111-111111111111";
const base = JSON.parse(readFileSync("tests/fixtures/studio-two-clip-composition.json", "utf8"));

async function open(page: Page) {
  const saves: { composition: { transitions: { kind: string; durationMs: number }[]; keyframes: { property: string; value: number }[] } }[] = [];
  let revision = 0;
  const composition = JSON.parse(JSON.stringify(base).replaceAll("http://localhost:3000", BASE_URL));
  await page.route(`**/api/studio/video/${ID}`, async (route) => {
    if (route.request().method() === "GET") {
      return route.fulfill({ json: { project: { id: ID, title: "Fixture film", composition: saves.at(-1)?.composition ?? composition, updated_at: "2026-12-17T00:00:00.000Z", business_id: null } } });
    }
    saves.push(route.request().postDataJSON());
    revision++;
    return route.fulfill({ json: { project: { id: ID, updated_at: `2026-12-17T00:00:${String(revision).padStart(2, "0")}.000Z` } } });
  });
  await page.route("**/api/studio/video", (r) => r.fulfill({ json: { projects: [] } }));
  await page.route(`**/api/studio/video/${ID}/export`, (r) => r.fulfill({ json: { exports: [] } }));
  await page.goto(`${BASE_URL}/studio/video/${ID}`, { waitUntil: "networkidle" });
  await expect(page.getByLabel("Scrub playhead")).toBeVisible();
  await page.getByLabel("Magnetic snap").uncheck();
  return saves;
}
const previewStyle = (page: Page) => page.locator("video").first().evaluate((v: HTMLVideoElement) => ({ opacity: v.style.opacity, transform: v.style.transform }));
async function scrub(page: Page, ms: number) {
  await page.getByLabel("Scrub playhead").evaluate((el: HTMLInputElement, value) => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    set.call(el, String(value));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, ms);
}

test.describe("Video Studio transitions and camera moves", () => {
  test("slide transition is saved and the preview pushes the next clip in", async ({ page }) => {
    const saves = await open(page);
    await page.locator('[role="button"]', { hasText: "demo.mp4" }).first().click();
    const controls = page.locator("[data-transition-controls]");
    await controls.getByRole("button", { name: "slide" }).click();
    await controls.getByRole("button", { name: "Apply transition" }).click();
    await expect.poll(() => saves.at(-1)?.composition.transitions ?? []).toEqual([expect.objectContaining({ kind: "slide", durationMs: 600 })]);

    // Offsets are composition pixels scaled to the preview (same model as the export):
    // half of a 1280 px frame at a 360 px preview is about 180 px.
    const shiftX = async () => Number(/^translate\((-?[\d.]+)px/.exec((await previewStyle(page)).transform)?.[1]);
    await scrub(page, 3300); // halfway through the 600 ms slide into clip 2
    await expect.poll(shiftX).toBeGreaterThan(120);
    expect(await shiftX()).toBeLessThan(240);
    await scrub(page, 4500);
    await expect.poll(shiftX).toBe(0);
    await expect(controls.getByRole("button", { name: "Update transition" })).toBeVisible();
  });

  test("fade dips through black in the preview; cut removes the transition", async ({ page }) => {
    const saves = await open(page);
    await page.locator('[role="button"]', { hasText: "demo.mp4" }).first().click();
    const controls = page.locator("[data-transition-controls]");
    await controls.getByRole("button", { name: "fade" }).click();
    await controls.getByRole("button", { name: "Apply transition" }).click();
    await expect.poll(() => saves.at(-1)?.composition.transitions[0]?.kind).toBe("fade");
    await scrub(page, 2850); // clip 1, inside its fade-out half
    await expect.poll(async () => Number((await previewStyle(page)).opacity)).toBeLessThan(0.9);
    await scrub(page, 1000);
    await expect.poll(async () => Number((await previewStyle(page)).opacity)).toBe(1);
    await controls.getByRole("button", { name: "cut" }).click();
    await controls.getByRole("button", { name: "Update transition" }).click();
    await expect.poll(() => saves.at(-1)?.composition.transitions.length).toBe(0);
  });

  test("camera push-in bakes editable keyframes and zooms the preview over the clip", async ({ page }) => {
    const saves = await open(page);
    await page.locator('[role="button"]', { hasText: "demo.mp4" }).first().click();
    await page.locator("[data-camera-controls]").getByRole("button", { name: "Push in" }).click();
    await expect.poll(() => saves.at(-1)?.composition.keyframes.filter((k) => k.property === "scale").length).toBe(2);
    const scaleAt = async (ms: number) => { await scrub(page, ms); await page.waitForTimeout(100); return Number(/scale\(([\d.]+)\)/.exec((await previewStyle(page)).transform)?.[1]); };
    const early = await scaleAt(100), late = await scaleAt(2900);
    expect(early).toBeLessThan(1.02);
    expect(late).toBeGreaterThan(1.1);
    await page.locator("[data-camera-controls]").getByRole("button", { name: "Remove camera move" }).click();
    await expect.poll(() => saves.at(-1)?.composition.keyframes.length).toBe(0);
  });
});

test("Yandé motion needs approval and survives reopening the saved project", async ({ page }) => {
  const saves = await open(page);
  const frames = [0, 2000].map((timeMs, i) => ({ property: "scale", timeMs, value: 1 + i, easing: "linear" }));
  await page.route("**/api/studio/timeline-edit-suggestion", async route => {
    expect(route.request().postData()).not.toContain("demo.mp4");
    await route.fulfill({ json: { frames } });
  });
  await page.locator('[role="button"]', { hasText: "demo.mp4" }).first().click();
  await page.getByLabel("Animate with Yandé").fill("Double the scale over two seconds");
  await page.getByText("Suggest keyframes").click();
  await page.getByText("Discard", { exact: true }).click();
  expect(saves.at(-1)?.composition.keyframes ?? []).toEqual([]);
  await page.getByText("Suggest keyframes").click();
  await page.getByText("Apply keyframes").click();
  await expect.poll(() => saves.at(-1)?.composition.keyframes.length).toBe(2);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => saves.at(-1)?.composition.keyframes.length).toBe(0);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect.poll(() => saves.at(-1)?.composition.keyframes.length).toBe(2);
  await page.reload({ waitUntil: "networkidle" });
  await page.getByLabel("Magnetic snap").uncheck();
  await scrub(page, 1000);
  await expect.poll(async () => (await previewStyle(page)).transform).toContain("scale(1.5)");
});

test("volume automation survives reopen and supports delete and undo", async ({page}) => {
  const saves = await open(page);
  const select = () => page.locator('[role="button"]', {hasText:"demo.mp4"}).first().click();
  const preview = () => page.locator("video").first().evaluate((v: HTMLVideoElement) => v.volume);
  await select();
  await scrub(page, 1000);
  await page.getByLabel("Volume keyframe level").evaluate((el: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, "0.4");
    el.dispatchEvent(new Event("input", {bubbles:true}));
  });
  await page.getByRole("button", {name:"Add volume keyframe"}).click();
  await expect.poll(preview).toBeCloseTo(0.4, 2);
  await expect.poll(() => saves.at(-1)?.composition.keyframes.some(k => k.property === "volume" && k.value === 0.4)).toBe(true);
  await page.reload({waitUntil:"networkidle"});
  await select();
  await scrub(page, 1000);
  await expect.poll(preview).toBeCloseTo(0.4, 2);
  await page.getByLabel("Remove volume keyframe at 1000 ms").click();
  await expect.poll(preview).toBeCloseTo(1, 2);
  await page.getByRole("button", {name:"Undo", exact:true}).click();
  await scrub(page, 1000);
  await expect.poll(preview).toBeCloseTo(0.4, 2);
});
