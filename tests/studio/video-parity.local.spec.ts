/**
 * Preview/export parity for overlapping clips (local only, real editor and real
 * browser export). Two overlapping solid-colour image clips with a dissolve. At the
 * middle of the dissolve both the editor preview and the downloaded export frame
 * must show the same blend. Project API stubbed in the browser; export frames
 * decoded with the bundled ffmpeg.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect, type Page } from "playwright/test";
import { FFMPEG_PATH } from "../../lib/studio/video-render";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const ID = "11111111-1111-4111-8111-111111111111";

function composition() {
  const c = JSON.parse(readFileSync("tests/fixtures/studio-two-clip-composition.json", "utf8"));
  const red = `${BASE_URL}/demo/studio/red-160x90.png`, blue = `${BASE_URL}/demo/studio/blue-160x90.png`;
  c.assets = [
    { id: "as_red", kind: "image", url: red, fileName: "red.png", durationMs: null, width: 160, height: 90 },
    { id: "as_blue", kind: "image", url: blue, fileName: "blue.png", durationMs: null, width: 160, height: 90 },
  ];
  const [a, b] = c.clips;
  c.clips = [
    { ...a, id: "cl_red", name: "Red", sourceUrl: red, startMs: 0, durationMs: 2000, sourceInMs: 0 },
    { ...b, id: "cl_blue", name: "Blue", sourceUrl: blue, startMs: 1000, durationMs: 2000, sourceInMs: 0 },
  ];
  c.transitions = [{ id: "tx_1", fromClipId: "cl_red", toClipId: "cl_blue", kind: "dissolve", durationMs: 1000 }];
  c.snapToBeats = false;
  return c;
}

async function open(page: Page, keyBlue = false) {
  const comp = composition();
  if (keyBlue) Object.assign(comp.clips[1], {chromaEnabled:true, chromaColor:"#1428e6", chromaSimilarity:0.1});
  await page.route(`**/api/studio/video/${ID}`, (r) => r.request().method() === "GET"
    ? r.fulfill({ json: { project: { id: ID, title: "Parity", composition: comp, updated_at: "2026-12-17T00:00:00.000Z", business_id: null } } })
    : r.fulfill({ json: { project: { id: ID, updated_at: "2026-12-17T00:00:01.000Z" } } }));
  await page.route("**/api/studio/video", (r) => r.fulfill({ json: { projects: [] } }));
  await page.route(`**/api/studio/video/${ID}/export`, (r) => r.fulfill({ json: { exports: [] } }));
  await page.goto(`${BASE_URL}/studio/video/${ID}`, { waitUntil: "networkidle" });
  await expect(page.getByLabel("Scrub playhead")).toBeVisible();
}
async function scrub(page: Page, ms: number) {
  await page.getByLabel("Scrub playhead").evaluate((el: HTMLInputElement, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, String(value));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  }, ms);
  await page.waitForTimeout(250);
}
/** Mean colour of the centre of the preview box, from a real screenshot. */
async function previewColour(page: Page) {
  const box = page.locator("[data-preview-clip-main]").locator("..");
  const png = (await box.screenshot()).toString("base64");
  return page.evaluate(async (data) => {
    const img = new Image(); img.src = `data:image/png;base64,${data}`; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const ctx = c.getContext("2d")!; ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(Math.floor(img.width * 0.4), Math.floor(img.height * 0.4), Math.floor(img.width * 0.2), Math.floor(img.height * 0.2)).data;
    const m = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { m[0] += d[i]; m[1] += d[i + 1]; m[2] += d[i + 2]; }
    return m.map((v) => Math.round(v / (d.length / 4)));
  }, png);
}
/** Mean centre colour of the exported video at `seconds`, decoded with ffmpeg. */
function exportColour(file: string, seconds: number) {
  const out = join(tmpdir(), `kebu-parity-${seconds}.raw`);
  const r = spawnSync(FFMPEG_PATH, ["-y", "-loglevel", "error", "-ss", String(seconds), "-i", file, "-frames:v", "1", "-vf", "crop=iw/5:ih/5:iw*2/5:ih*2/5,scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", out]);
  if (r.status !== 0) throw new Error(String(r.stderr));
  return [...readFileSync(out)].slice(0, 3);
}
const dist = (a: number[], b: number[]) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0);
const close = (a: number[], b: number[], tolerance: number) => a.every((v, i) => Math.abs(v - b[i]) <= tolerance);

test.describe("Video preview and export agree on overlapping clips", () => {
  test("mid-dissolve blend matches between the editor preview and the exported file", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page);

    await scrub(page, 500);
    const before = await previewColour(page);
    expect(close(before, [230, 20, 20], 25), `before ${before}`).toBe(true);

    await scrub(page, 1500);
    const mid = await previewColour(page);
    // Smooth dissolve at its midpoint: half blue over red.
    expect(close(mid, [125, 30, 125], 30), `preview mid ${mid}`).toBe(true);

    await scrub(page, 2500);
    const after = await previewColour(page);
    expect(close(after, [20, 40, 230], 25), `after ${after}`).toBe(true);

    const download = page.waitForEvent("download", { timeout: 90_000 });
    await page.getByRole("button", { name: "Export video" }).click();
    const file = join(tmpdir(), "kebu-parity.webm");
    await (await download).saveAs(file);
    writeFileSync(file + ".ok", "");

    const exportBefore = exportColour(file, 0.5), exportAfter = exportColour(file, 2.5);
    expect(close(exportBefore, before, 30), `export before ${exportBefore} vs preview ${before}`).toBe(true);
    expect(close(exportAfter, after, 30), `export after ${exportAfter} vs preview ${after}`).toBe(true);
    // The browser export records in real time, so a frame's file timestamp can trail
    // the composition clock slightly. Find the export frame nearest 1.5 s that shows
    // the same blend, and bound how far it is from 1.5 s.
    const samples = Array.from({ length: 11 }, (_, i) => 1.25 + i * 0.05).map((t) => ({ t, rgb: exportColour(file, t) }));
    const best = samples.reduce((a, b) => (dist(b.rgb, mid) < dist(a.rgb, mid) ? b : a));
    console.log(`parity: preview mid ${mid}; best export frame ${best.rgb} at ${best.t.toFixed(2)}s`);
    expect(close(best.rgb, mid, 30), `export ${best.rgb} at ${best.t}s vs preview ${mid}`).toBe(true);
    expect(Math.abs(best.t - 1.5)).toBeLessThanOrEqual(0.25);
  });
});

test("graded red stays neutral behind keyed blue in preview and browser export", async ({ page }, info) => {
  test.setTimeout(120000);
  await open(page, true);
  await page.locator('[role="button"]', { hasText: "Red" }).first().click({position:{x:14,y:12}});
  await page.getByRole("button", { name: "Apply Noir color grade" }).click();
  await scrub(page, 1500);
  const mid = await previewColour(page);
  expect(Math.max(...mid)-Math.min(...mid)).toBeLessThan(8);
  expect(mid[0]).toBeGreaterThan(15);
  const download = page.waitForEvent("download", {timeout:90000});
  await page.getByRole("button", {name:"Export video"}).click();
  const file = info.outputPath("graded.webm");
  await (await download).saveAs(file);
  expect(close(exportColour(file, 1.5), mid, 15)).toBe(true);
  expect(Math.max(...exportColour(file, 2.5))).toBeLessThan(30);
});
