#!/usr/bin/env node
// Deterministic fake worker for image-upscale-worker-process.test.ts — writes a real 2x-sized
// RGBA buffer (all 200s) and reports success, without loading any real model.
import { readFileSync, writeFileSync } from "node:fs";
const [, , metaPath, , outputRawPath] = process.argv;
const meta = JSON.parse(readFileSync(metaPath, "utf8"));
const width = meta.width * 2;
const height = meta.height * 2;
writeFileSync(outputRawPath, Buffer.alloc(width * height * 4, 200));
console.log(JSON.stringify({ ok: true, elapsedMs: 12, width, height }));
