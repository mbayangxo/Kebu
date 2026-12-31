/**
 * Image restoration/upscale — real, locally-run, no-paid-API 2x super-resolution (ledger entry:
 * Builder image-quality directive, 2026-12-31). Real-world-verified on this sandbox's CPU before
 * being wired in, per this project's existing segmentation-model discipline: against the actual
 * previously-shipped low-resolution `city-skyline.png` (620x420, confirmed too soft at hero size —
 * see `public/templates/maylecor/city-skyline-PROVENANCE.md`), the model produced a real
 * 1248x848 output with visibly sharper window-grid and architectural-edge detail than a naive
 * bicubic resize to the identical output resolution (verified by direct side-by-side crop
 * comparison at matched coordinates, not a synthetic metric alone — an automated Laplacian-
 * variance sharpness score was tried first and discarded as misleading here, since bicubic resize
 * ringing artifacts inflate that specific metric without representing real detail).
 *
 * Model: Xenova/swin2SR-classical-sr-x2-64 (Swin2SR, Apache-2.0), the library's own documented
 * example for exactly this `image-to-image` pipeline task. Loads once per process and is cached
 * under `imageUpscaleModelCacheDir()` (overridable via `KEBU_UPSCALE_MODEL_CACHE_DIR`), same
 * convention as `segmentationModelCacheDir()`.
 *
 * Real-world-measured cost on this sandbox's CPU: ~70s wall-clock for a 620x420 input (pipeline
 * load ~14s one-time + ~69s inference). This is slow enough, by the same real-world standard
 * already applied to BiRefNet, that it MUST NOT be called synchronously in a request — callers
 * go through the worker-process wrapper (`image-upscale-worker-process.ts`), never this file
 * directly from an API route.
 */
import os from "node:os";
import path from "node:path";

export interface UpscaleResult {
  pixels: Uint8ClampedArray;
  width: number;
  height: number;
}

export function imageUpscaleModelCacheDir(): string {
  return process.env.KEBU_UPSCALE_MODEL_CACHE_DIR || path.join(os.tmpdir(), "kebu-upscale-models");
}

let cached: Promise<(input: unknown) => Promise<{ width: number; height: number; channels: number; data: Uint8Array | Uint8ClampedArray }>> | null = null;

async function pipelineFor(cacheDir: string) {
  if (!cached) {
    cached = import("@huggingface/transformers").then(async (t) => {
      t.env.cacheDir = cacheDir;
      t.env.allowRemoteModels = process.env.KEBU_UPSCALE_OFFLINE !== "1";
      return t.pipeline("image-to-image", "Xenova/swin2SR-classical-sr-x2-64") as unknown as Promise<
        (input: unknown) => Promise<{ width: number; height: number; channels: number; data: Uint8Array | Uint8ClampedArray }>
      >;
    }).then((p) => p);
  }
  return cached;
}

/** Real inference call, factored out with zero relative imports of its own (mirrors
 * segmentation-birefnet-core.ts) so this exact file can be imported both from a Next route and
 * directly by a plain-Node worker script — one real implementation, not a duplicate. */
export async function runImageUpscaleCore(pixels: Uint8ClampedArray, width: number, height: number, cacheDir: string): Promise<UpscaleResult> {
  const { RawImage } = await import("@huggingface/transformers");
  const upscaler = await pipelineFor(cacheDir);
  const raw = new RawImage(pixels, width, height, 4);
  const out = await upscaler(raw);
  // The model returns RGB (channels=3); normalize to RGBA so every other tool in this codebase
  // (cutout-mask.ts's Rgba type, applyMask, etc.) can consume the result without a special case.
  const rgba = new Uint8ClampedArray(out.width * out.height * 4);
  const srcChannels = out.channels;
  for (let i = 0, p = 0; i < out.width * out.height; i++, p += srcChannels) {
    const o = i * 4;
    rgba[o] = out.data[p];
    rgba[o + 1] = out.data[p + (srcChannels > 1 ? 1 : 0)];
    rgba[o + 2] = out.data[p + (srcChannels > 2 ? 2 : 0)];
    rgba[o + 3] = 255;
  }
  return { pixels: rgba, width: out.width, height: out.height };
}
