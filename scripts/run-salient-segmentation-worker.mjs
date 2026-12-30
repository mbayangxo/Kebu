#!/usr/bin/env node
/**
 * Real, isolated child-process runner for BiRefNet (ledger D36) — spawned by
 * app/api/create/segment/salient/route.ts via `node:child_process` `execFile`. This is genuine
 * process isolation for the real OOM risk the D36 investigation reproduced (two BiRefNet images
 * in one process): a kernel OOM-kill terminates THIS short-lived child only — it cannot be caught
 * as a JS error inside the same process it happens in, which is exactly why same-process
 * try/catch alone was never going to be real protection and this script exists.
 *
 * Imports lib/create/segmentation-birefnet-core.ts directly (explicit .ts extension, required by
 * plain Node's own ESM resolver) — that file itself has zero runtime relative imports (only
 * `import type`, fully erased, and `@huggingface/transformers`, a real resolvable package), so it
 * loads here with no extension-resolution problem. One real implementation, never duplicated:
 * both this worker and segmentation-engine.ts call this exact same function.
 *
 * Usage: node scripts/run-salient-segmentation-worker.mjs <input-rgba.json-meta> <input.raw> <output-mask.raw>
 *   <input.raw>       — raw RGBA pixel bytes (width*height*4), no header
 *   <meta>             — JSON {"width":N,"height":N,"cacheDir":"..."}
 * Writes the output mask as raw single-channel bytes (width*height) to <output-mask.raw>, then
 * prints one JSON line to stdout: {"ok":true,"elapsedMs":N} on success.
 * On failure (including a caught, non-OOM error) prints {"ok":false,"error":"..."} to stdout and
 * exits 1. An OOM kill instead terminates this process with no output and a non-zero/signal exit
 * code — the parent (the API route) must treat "process exited with no JSON output" as its own
 * distinct, named failure state (see FAILURE_NO_OUTPUT in the route), not assume a crash means
 * the same thing as a normal thrown error.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { runBiRefNetCore } from "../lib/create/segmentation-birefnet-core.ts";

async function main() {
  const [, , metaPath, inputRawPath, outputRawPath] = process.argv;
  if (!metaPath || !inputRawPath || !outputRawPath) {
    console.log(JSON.stringify({ ok: false, error: "Usage: run-salient-segmentation-worker.mjs <meta.json> <input.raw> <output.raw>" }));
    process.exit(1);
  }
  const meta = JSON.parse(readFileSync(metaPath, "utf8"));
  const input = readFileSync(inputRawPath);
  const pixels = new Uint8ClampedArray(input.buffer, input.byteOffset, input.byteLength);
  const t0 = Date.now();
  const mask = await runBiRefNetCore(pixels, meta.width, meta.height, meta.cacheDir);
  writeFileSync(outputRawPath, Buffer.from(mask.data));
  console.log(JSON.stringify({ ok: true, elapsedMs: Date.now() - t0, maskWidth: mask.width, maskHeight: mask.height }));
}

main().catch((err) => {
  console.log(JSON.stringify({ ok: false, error: String(err?.message ?? err) }));
  process.exit(1);
});
