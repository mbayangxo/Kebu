#!/usr/bin/env node
// Deterministic fake worker for segmentation-worker-process.test.ts — writes a real small mask
// (all 255s, same length as the real input) and reports success, without loading any real model.
import { readFileSync, writeFileSync } from "node:fs";
const [, , metaPath, inputRawPath, outputRawPath] = process.argv;
const meta = JSON.parse(readFileSync(metaPath, "utf8"));
const size = meta.width * meta.height;
writeFileSync(outputRawPath, Buffer.alloc(size, 255));
console.log(JSON.stringify({ ok: true, elapsedMs: 12, maskWidth: meta.width, maskHeight: meta.height }));
