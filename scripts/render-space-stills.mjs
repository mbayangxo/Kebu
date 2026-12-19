#!/usr/bin/env node
/**
 * Renders original stills of a KEBU 3D space (one per chapter, landscape and
 * portrait) from the procedural scene itself, plus a manifest with each
 * chapter's marker position. Output is KEBU-owned: no photos, models or
 * textures go in, only lib/create/immersive-space*.ts.
 *
 * Usage (dev server running): node scripts/render-space-stills.mjs [baseUrl] [preset] [outDir] [manifest]
 * Chrome: CHROME_PATH (default /usr/bin/google-chrome).
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { chromium } from "playwright";

const base = process.argv[2] ?? "http://localhost:3000";
const preset = process.argv[3] ?? "aircraft";
const outDir = process.argv[4] ?? "public/templates/kdirection/cabin-stills";
const manifestPath = process.argv[5] ?? "lib/create/kdirection-cabin-stills.json";
const sizes = { landscape: [1600, 900], portrait: [810, 1440] };

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? "/usr/bin/google-chrome",
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
await mkdir(outDir, { recursive: true });
const manifest = { generator: "scripts/render-space-stills.mjs", source: `SPACE_PRESETS.${preset}() rendered by lib/create/immersive-space-three.ts`, rights: "Original KEBU render; no third-party assets.", stills: {} };
for (const [orientation, [w, h]] of Object.entries(sizes)) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  for (let stop = 0; stop < 12; stop++) {
    await page.goto(`${base}/create/demo/space-still-fixture?preset=${preset}&stop=${stop}&time=day`, { waitUntil: "networkidle" });
    await page.waitForSelector('[data-testid="space-stage"][data-ready="true"]', { timeout: 180_000 });
    await page.waitForTimeout(1200);
    const shot = await page.evaluate(() => window.__kebuStill());
    if (!shot) throw new Error("capture failed");
    const file = `${orientation}-${stop + 1}.webp`;
    await writeFile(`${outDir}/${file}`, Buffer.from(shot.dataUrl.split(",")[1], "base64"));
    (manifest.stills[orientation] ??= []).push({ stop, src: `/${outDir.replace(/^public\//, "")}/${file}`, width: shot.width, height: shot.height, hotspots: shot.hotspots.filter((h) => h.visible) });
    console.log(orientation, stop, shot.width, "x", shot.height);
    // Stop when the preset has no further chapters.
    if (stop + 1 >= (await page.evaluate(() => window.__kebuStopCount ?? 0))) break;
  }
  await page.close();
}
await mkdir(dirname(manifestPath), { recursive: true });
await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
await browser.close();
