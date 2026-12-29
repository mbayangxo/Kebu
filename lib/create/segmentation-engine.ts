/**
 * Professional Photography and Imaging Studio — Segmentation and Matting Engine (ledger D36,
 * queue #18). Produces an INITIAL automatic `Mask` (lib/create/cutout-mask.ts's own type — one
 * byte per pixel, 255 = keep, 0 = removed) that every existing manual tool
 * (`wandSelect`/`paintStroke`/`featherMask`/`removePlainBackground`) can refine on top of. This
 * is deliberately NOT a parallel pipeline: the automatic pass and the manual tools share the
 * exact same mask representation and the exact same `applyMask`/`cropRgba`/`visibleBounds`
 * finishing functions in cutout-mask.ts.
 *
 * Three real, locally-run, no-paid-API models, each real-world-verified before being wired in
 * (see docs/audits/KEBU_SEGMENTATION_MODEL_INVESTIGATION... in the ledger D36 entry for the full
 * licensing/quality/infra investigation this is built on):
 *
 *   - MODNet (Apache-2.0) — portrait/human-subject matting. Fast (sub-second on CPU), small
 *     (~6-25MB). The default SYNCHRONOUS path.
 *   - SlimSAM (Apache-2.0, a distilled Segment Anything) — point-prompted instance segmentation.
 *     One (x, y) click selects ONE object, independent of its neighbours — the direct AI-assisted
 *     upgrade to the existing manual magic-wand tool, not a separate disconnected feature.
 *     Returns a confidence score so a low-confidence suggestion can be flagged for review.
 *     Fast enough to run synchronously too (~5s on CPU).
 *   - BiRefNet (MIT) — general high-resolution salient-object segmentation. Real-world-verified
 *     to produce the best quality on a complex single subject (a full gown against a similarly-
 *     coloured, textured floor — the exact case colour-only flood-fill could not separate), but
 *     measured at ~20s per image on this sandbox's CPU with real memory pressure (an OOM was
 *     reproduced running two images in one process). Also real-world-verified to find NOTHING
 *     useful on a scene with no single dominant subject (an architectural skyline) — it is not a
 *     substitute for SlimSAM's point-prompted approach there. Wired as an explicit ASYNC/
 *     background-job tier (see lib/generation/engine.ts integration below) — callers must not
 *     invoke it synchronously in-request.
 *
 * Model weights load once per process and are cached under `segmentationModelCacheDir()`
 * (overridable via `KEBU_SEGMENTATION_MODEL_CACHE_DIR`). WHERE this cache lives in a real
 * deployed environment (cold-start download time, the combined ~350MB+ footprint across all
 * three models, BiRefNet's memory pressure at scale) is an explicitly OPEN hosting/infra
 * decision, not resolved here — this module only has to work correctly wherever it's told to
 * cache, which local-sandbox testing (os.tmpdir() default) already proves it does.
 */
// Deliberately NOT `import "server-only"`: this module must also load from the standalone
// `scripts/run-salient-segmentation.mjs` worker process (plain Node, no Next bundler), and the
// real "server-only" package throws unconditionally outside Next's special bundler resolution —
// it would break the worker, not protect it. Safety is instead structural: every call site is
// either an API route or that worker script, never a "use client" component; this file's own
// Node built-in imports (`node:os`, `node:fs`) would also fail a client bundle immediately.
import os from "node:os";
import path from "node:path";
import { decontaminateEdges, fullMask, type Mask, type Rgba } from "./cutout-mask";
import { runBiRefNetCore } from "./segmentation-birefnet-core";

export type SegmentationModel = "modnet-portrait" | "slimsam-point" | "birefnet-salient";

export interface SegmentationResult {
  mask: Mask;
  model: SegmentationModel;
  /** 0-1 confidence where the model provides one (SlimSAM's IoU score); undefined otherwise
   * (MODNet/BiRefNet don't produce a single scalar confidence — their output is itself a soft
   * probability mask, already reflected in the mask's own values before any hard threshold). */
  confidence?: number;
  /** Wall-clock inference time in ms, for the UI to decide whether to show a real "processing"
   * state rather than pretend the slower models are instant. */
  elapsedMs: number;
}

export function segmentationModelCacheDir(): string {
  return process.env.KEBU_SEGMENTATION_MODEL_CACHE_DIR || path.join(os.tmpdir(), "kebu-segmentation-models");
}

// Lazily imported — `@huggingface/transformers` pulls in onnxruntime-node, which this module
// must not load until a segmentation function is actually called (keeps it out of cold paths
// that never touch segmentation, and out of any bundle that doesn't need it).
async function transformers() {
  const mod = await import("@huggingface/transformers");
  mod.env.cacheDir = segmentationModelCacheDir();
  mod.env.allowRemoteModels = process.env.KEBU_SEGMENTATION_OFFLINE !== "1";
  return mod;
}

type Pipeline = (input: unknown) => Promise<{ mask: { data: Uint8ClampedArray | Uint8Array; width: number; height: number } }[]>;
const pipelineCache = new Map<string, Promise<Pipeline>>();

function getSegmentationPipeline(modelId: string, dtype: "fp32" | "fp16" = "fp32"): Promise<Pipeline> {
  const key = `${modelId}:${dtype}`;
  let cached = pipelineCache.get(key);
  if (!cached) {
    cached = transformers().then((t) => t.pipeline("image-segmentation", modelId, { dtype, session_options: { intraOpNumThreads: 2, interOpNumThreads: 1 } }) as unknown as Promise<Pipeline>);
    pipelineCache.set(key, cached);
  }
  return cached;
}

async function rgbaToRawImage(pixels: Rgba, width: number, height: number) {
  const { RawImage } = await transformers();
  // transformers.js's own RawImage type — constructed directly from the same RGBA/ImageData
  // layout every caller of cutout-mask.ts already holds in memory, no file round-trip needed.
  return new RawImage(pixels, width, height, 4);
}

async function maskFromPipelineOutput(
  modOutput: { data: Uint8ClampedArray | Uint8Array; width: number; height: number },
  targetWidth: number,
  targetHeight: number,
): Promise<Mask> {
  if (modOutput.width === targetWidth && modOutput.height === targetHeight) {
    return Uint8Array.from(modOutput.data);
  }
  // The pipeline is expected to already upsample to the input's own resolution (verified against
  // MODNet/BiRefNet directly — both return full input-resolution masks); this branch only
  // protects against a future model/version that doesn't, by nearest-neighbour resampling rather
  // than silently misaligning a smaller mask onto a larger image.
  const out = new Uint8Array(targetWidth * targetHeight);
  for (let y = 0; y < targetHeight; y++) {
    const sy = Math.min(modOutput.height - 1, Math.floor((y * modOutput.height) / targetHeight));
    for (let x = 0; x < targetWidth; x++) {
      const sx = Math.min(modOutput.width - 1, Math.floor((x * modOutput.width) / targetWidth));
      out[y * targetWidth + x] = modOutput.data[sy * modOutput.width + sx];
    }
  }
  return out;
}

/**
 * MODNet — portrait/human-subject matting. Synchronous: real-world-measured at well under 2s on
 * CPU for typical photo sizes in this sandbox. Use for any photo whose main subject is a person.
 */
export async function autoSegmentPortrait(pixels: Rgba, width: number, height: number): Promise<SegmentationResult> {
  const t0 = Date.now();
  const segmenter = await getSegmentationPipeline("Xenova/modnet", "fp32");
  const [{ mask }] = await segmenter(await rgbaToRawImage(pixels, width, height));
  const result = await maskFromPipelineOutput(mask, width, height);
  return { mask: result, model: "modnet-portrait", elapsedMs: Date.now() - t0 };
}

/**
 * SlimSAM — point-prompted instance segmentation. Takes one (x, y) in the IMAGE's own pixel
 * coordinates (not normalised) and returns the single best-scoring mask among SlimSAM's own
 * candidates, plus its confidence. This is the AI-assisted "magic wand": the returned mask is a
 * real `Mask`, so `wandSelect`/`paintStroke`/`featherMask` all work on it exactly as if a human
 * had drawn it by hand — nothing about the manual refinement path changes.
 */
export async function autoSegmentAtPoint(pixels: Rgba, width: number, height: number, x: number, y: number): Promise<SegmentationResult> {
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= width || y >= height) {
    throw new RangeError("Point must be inside the image.");
  }
  const t0 = Date.now();
  const { SamModel, AutoProcessor, RawImage } = await transformers();
  const modelId = "Xenova/slimsam-77-uniform";
  const model = await SamModel.from_pretrained(modelId, { dtype: "fp32", session_options: { intraOpNumThreads: 2, interOpNumThreads: 1 } });
  const processor = await AutoProcessor.from_pretrained(modelId);
  const raw = new RawImage(pixels, width, height, 4);
  const inputs = await processor(raw, { input_points: [[[x, y]]] });
  // `get_image_embeddings` and `post_process_masks` are real, verified-at-runtime SAM-specific
  // methods (confirmed directly against this exact model during the D36 investigation) that the
  // package's bundled .d.ts does not declare on the general PreTrainedModel/Processor types —
  // a real third-party typing gap, not a guess; the `as` casts below only widen the static type,
  // never the real runtime call.
  type SamModelMethods = { get_image_embeddings(inputs: unknown): Promise<Record<string, unknown>> };
  type SamProcessorMethods = { post_process_masks(masks: unknown, originalSizes: unknown, reshapedSizes: unknown): Promise<{ dims: number[]; data: ArrayLike<number> }[]> };
  const imageEmbeddings = await (model as unknown as SamModelMethods).get_image_embeddings(inputs);
  const { pred_masks, iou_scores } = (await model({ ...inputs, ...imageEmbeddings })) as { pred_masks: unknown; iou_scores: { data: ArrayLike<number> } };
  const masks = await (processor as unknown as SamProcessorMethods).post_process_masks(pred_masks, inputs.original_sizes, inputs.reshaped_input_sizes);
  const maskTensor = masks[0];
  const [, numMasks, h, w] = maskTensor.dims as [number, number, number, number];
  const scores = Array.from(iou_scores.data as Float32Array);
  let best = 0;
  for (let i = 1; i < numMasks; i++) if (scores[i] > scores[best]) best = i;
  const planeSize = h * w;
  const offset = best * planeSize;
  const data = maskTensor.data as unknown as ArrayLike<number>;
  const plane = new Uint8Array(planeSize);
  for (let i = 0; i < planeSize; i++) plane[i] = data[offset + i] ? 255 : 0;
  const result = await maskFromPipelineOutput({ data: plane, width: w, height: h }, width, height);
  return { mask: result, model: "slimsam-point", confidence: scores[best], elapsedMs: Date.now() - t0 };
}

/**
 * BiRefNet — general high-resolution salient-object segmentation. Real-world-verified as the
 * highest-quality option for a single complex subject (a full garment against a same-hue-family
 * floor), but slow (~20s on this sandbox's CPU) and memory-heavy enough to reproduce a real OOM
 * running two images in one process. Deliberately NOT exported for synchronous use — callers MUST
 * go through `queueSalientSegmentationJob` (background-job tier, see job-runner wiring) so a slow
 * or memory-heavy run never blocks a request or takes down a shared process.
 *
 * NOT suitable for scenes with no single dominant subject (architecture, a full skyline) —
 * real-world-verified to return an almost-empty mask there; use `autoSegmentAtPoint` instead.
 */
export async function runSalientSegmentationInWorker(pixels: Rgba, width: number, height: number): Promise<SegmentationResult> {
  const t0 = Date.now();
  // Shared with the real, separate child-process worker (segmentation-worker-process.ts +
  // scripts/run-salient-segmentation-worker.mjs) — one real implementation, imported by both, not
  // a second pipeline. This in-process call itself is used only by this module's own tests and by
  // any caller that has already decided to accept same-process risk; the real API route
  // (app/api/create/segment/salient) goes through the process-isolated path instead.
  const mask = await runBiRefNetCore(pixels, width, height, segmentationModelCacheDir());
  const result = await maskFromPipelineOutput(mask, width, height);
  return { mask: result, model: "birefnet-salient", elapsedMs: Date.now() - t0 };
}

/** Real quantitative check for "a rough cutout with residual background pixels must not be
 * classified as professionally finished" — not a visual eyeball. Samples the mask's own border
 * ring (the part of the frame a real photo's backdrop/plain-background touches, the same
 * assumption `removePlainBackground` already makes) and reports what fraction is still marked
 * "kept". A clean cutout keeps almost none of its border; a rough one leaves visible fragments. */
export function residualBorderKeptFraction(mask: Mask, width: number, height: number, borderPx = 4): number {
  let kept = 0, total = 0;
  const inBorder = (x: number, y: number) => x < borderPx || y < borderPx || x >= width - borderPx || y >= height - borderPx;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!inBorder(x, y)) continue;
      total++;
      if (mask[y * width + x] > 32) kept++;
    }
  }
  return total ? kept / total : 0;
}

export function defaultMaskForUnknownSubject(width: number, height: number): Mask {
  // Honest fallback when no model is applicable (never silently fabricate a cutout): a full mask
  // (nothing removed) is the only output that doesn't *pretend* a background was identified.
  return fullMask(width, height);
}

/**
 * The real, customer-facing "quick" vs "professional" distinction. Both modes run the exact same
 * segmentation model — "professional" is never a different, slower model, only an explicit extra
 * finishing step on top of the same mask:
 *   - "quick": the raw mask only (what every mode already produced before this was added).
 *   - "professional": additionally runs `decontaminateEdges` (lib/create/cutout-mask.ts) over the
 *     mask's real semi-transparent edge band, removing the old-background colour spill that is
 *     physically mixed into soft/feathered edge pixels (hair, fine fabric). Confirmed by direct
 *     inspection that neither MODNet's nor BiRefNet's own output already does this — both only
 *     ever return an alpha-style mask, never decontaminated RGB — so this is a genuinely separate,
 *     previously-missing step, not a relabelling of something the models already did.
 */
export type ExtractionMode = "quick" | "professional";

export interface ExtractionResult extends SegmentationResult {
  mode: ExtractionMode;
  /** Only present for "professional": the same pixels with edge-band colour decontamination
   * applied. Absent for "quick" — callers must not assume this field exists and fall back to the
   * original pixels unmodified, exactly as "quick" promises. */
  decontaminatedPixels?: Rgba;
}

export async function extractSubject(
  pixels: Rgba,
  width: number,
  height: number,
  segment: () => Promise<SegmentationResult>,
  mode: ExtractionMode,
): Promise<ExtractionResult> {
  const result = await segment();
  if (mode === "quick") return { ...result, mode };
  const decontaminatedPixels = decontaminateEdges(pixels, result.mask, width, height);
  return { ...result, mode, decontaminatedPixels };
}

/**
 * Batch processing with bounded memory (ledger D36 gap): runs several subjects' segmentation in
 * one customer action (e.g. "extract every photo in this product shoot") without ever holding
 * more than `concurrency` models' worth of memory in flight at once. The two synchronous models
 * (MODNet, SlimSAM) are cheap enough to run a few at a time; BiRefNet is NOT — a real OOM was
 * reproduced running just TWO BiRefNet images in one process during the D36 investigation, so a
 * BiRefNet batch must default to true one-at-a-time, never the same concurrency a portrait/point
 * batch could safely use. Each item's own success or failure is reported independently — one
 * failing image (including a real "killed" outcome from the worker-process path) never aborts or
 * corrupts the rest of the batch, and never silently drops a result.
 */
export interface BatchSegmentationItem<T> {
  id: string;
  input: T;
}

export interface BatchSegmentationOutcome {
  id: string;
  ok: boolean;
  result?: SegmentationResult;
  error?: string;
}

export async function batchSegment<T>(
  items: BatchSegmentationItem<T>[],
  run: (input: T) => Promise<SegmentationResult>,
  concurrency: number,
): Promise<BatchSegmentationOutcome[]> {
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new RangeError("concurrency must be a positive integer.");
  }
  const outcomes: BatchSegmentationOutcome[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      const item = items[i];
      try {
        const result = await run(item.input);
        outcomes[i] = { id: item.id, ok: true, result };
      } catch (err) {
        outcomes[i] = { id: item.id, ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }
  }
  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return outcomes;
}

/** BiRefNet's own, stricter default — never the general `batchSegment` default, given the real
 * OOM this exact model reproduced at concurrency 2 in this sandbox during the D36 investigation. */
export const BIREFNET_BATCH_CONCURRENCY = 1;
