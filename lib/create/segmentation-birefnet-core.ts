/**
 * BiRefNet's own inference call, factored out with ZERO relative imports of its own (only
 * `@huggingface/transformers`, a real resolvable npm package) so this exact file can be imported
 * both from `segmentation-engine.ts` (extensionless, fine under Next/Vitest's bundler-style
 * resolution) AND directly by `scripts/run-salient-segmentation-worker.mjs` (plain Node, which —
 * unlike a bundler — requires explicit file extensions on RELATIVE imports; this file simply has
 * none to trip over). One real implementation, not a duplicated second one — the worker script
 * imports this exact file.
 */
import type { Rgba } from "./cutout-mask";

export interface BiRefNetMaskOutput {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

let cached: Promise<(input: unknown) => Promise<{ mask: BiRefNetMaskOutput }[]>> | null = null;

async function pipelineFor(cacheDir: string) {
  if (!cached) {
    cached = import("@huggingface/transformers").then(async (t) => {
      t.env.cacheDir = cacheDir;
      t.env.allowRemoteModels = process.env.KEBU_SEGMENTATION_OFFLINE !== "1";
      return t.pipeline("image-segmentation", "onnx-community/BiRefNet_lite-ONNX", { dtype: "fp16", session_options: { intraOpNumThreads: 2, interOpNumThreads: 1, enableCpuMemArena: false } }) as unknown as Promise<(input: unknown) => Promise<{ mask: BiRefNetMaskOutput }[]>>;
    }).then((p) => p);
  }
  return cached;
}

export async function runBiRefNetCore(pixels: Rgba, width: number, height: number, cacheDir: string): Promise<BiRefNetMaskOutput> {
  const { RawImage } = await import("@huggingface/transformers");
  const segmenter = await pipelineFor(cacheDir);
  const raw = new RawImage(pixels, width, height, 4);
  const [{ mask }] = await segmenter(raw);
  return mask;
}
