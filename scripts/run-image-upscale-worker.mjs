#!/usr/bin/env node
/**
 * Real, isolated child-process runner for the image-upscale model (Builder image-quality
 * directive, 2026-12-31) — mirrors scripts/run-salient-segmentation-worker.mjs exactly, same real
 * reason: a ~70s CPU-bound model call with real memory pressure must not risk taking down the
 * parent process if it runs out of memory or hangs.
 *
 * Usage: node scripts/run-image-upscale-worker.mjs <meta.json> <input.raw> <output.raw>
 *   <input.raw>  — raw RGBA pixel bytes (width*height*4), no header
 *   <meta>       — JSON {"width":N,"height":N,"cacheDir":"..."}
 * Writes the output RGBA pixels to <output.raw>, then prints one JSON line to stdout:
 * {"ok":true,"elapsedMs":N,"width":N,"height":N} on success, or {"ok":false,"error":"..."} and
 * exits 1 on a caught error. An OOM kill instead terminates this process with no output — the
 * parent must treat "exited with no JSON output" as its own distinct failure state, same as the
 * segmentation worker's contract.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { runImageUpscaleCore } from "../lib/create/image-upscale-core.ts";

async function main() {
  const [, , metaPath, inputRawPath, outputRawPath] = process.argv;
  if (!metaPath || !inputRawPath || !outputRawPath) {
    console.log(JSON.stringify({ ok: false, error: "Usage: run-image-upscale-worker.mjs <meta.json> <input.raw> <output.raw>" }));
    process.exit(1);
  }
  const meta = JSON.parse(readFileSync(metaPath, "utf8"));
  const input = readFileSync(inputRawPath);
  const pixels = new Uint8ClampedArray(input.buffer, input.byteOffset, input.byteLength);
  const t0 = Date.now();
  try {
    const result = await runImageUpscaleCore(pixels, meta.width, meta.height, meta.cacheDir);
    writeFileSync(outputRawPath, Buffer.from(result.pixels.buffer, result.pixels.byteOffset, result.pixels.byteLength));
    console.log(JSON.stringify({ ok: true, elapsedMs: Date.now() - t0, width: result.width, height: result.height }));
  } catch (err) {
    console.log(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : String(err) }));
    process.exit(1);
  }
}

main();
