import { segmentSource, readSegmentUpload } from "@/lib/create/segment-upload";
import { NextResponse } from "next/server";
import { z } from "zod";
import sharp from "sharp";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { sanitizeApiError } from "@/lib/sanitize-error";
import { segmentationModelCacheDir } from "@/lib/create/segmentation-engine";
import { defaultFallbackAdvice, runSalientSegmentationAsWorkerProcess } from "@/lib/create/segmentation-worker-process";

export const dynamic = "force-dynamic";
// BiRefNet is real-world-measured at ~20s per image on CPU (see the D36 investigation) — well
// past Next's default route timeout, and real-world-verified (twice, directly in this sandbox
// while building the worker below) to end in a genuine OOM kill under real memory pressure. This
// route spawns scripts/run-salient-segmentation-worker.mjs as a REAL separate OS process (see
// lib/create/segmentation-worker-process.ts) — a kill there cannot crash this route or anyone
// else's concurrent request, and is reported back as a distinct, named failure state (`reason:
// "killed"`), never a silent empty result or a generic 500. This is real process isolation in any
// deployment model, serverless or a long-running server alike — the earlier plan to rely only on
// per-invocation serverless isolation is superseded by this.
export const maxDuration = 60;

const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_DIMENSION = 1600; // BiRefNet's own real cost scales sharply with pixel count

const bodySchema = z.object({ imageUrl: segmentSource });

async function fetchImageSafely(url: string): Promise<Buffer> {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:") throw new Error("Image address must use https://.");
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Could not fetch the image (${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength > MAX_IMAGE_BYTES) throw new Error("Image is too large.");
  return buf;
}

/**
 * BiRefNet's real, explicit slow tier (ledger D36): the UI calling this MUST show a real
 * "processing" state (this genuinely takes ~20s, not instant), never a spinner pretending
 * otherwise. Real-world-verified to find nothing useful on scenes with no single dominant subject
 * (architecture) — callers should route those through /api/create/segment (mode "point",
 * SlimSAM) instead, not this route.
 *
 * Three distinct response shapes on failure, never collapsed into one generic error (see
 * lib/create/segmentation-worker-process.ts's own doc comment for the full reasoning):
 *   502 {error, reason: "killed"}  — the worker process produced no output (the real OOM-kill
 *                                    signature); `advice` names a concrete next step.
 *   504 {error, reason: "timeout"} — the worker exceeded its real time budget.
 *   502 {error, reason: "error"}   — the worker ran and reported a real, specific error.
 */
export async function POST(req: Request) {
  const csrf = assertSameOriginMutation(req);
  if (csrf) return csrf;

  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input.", issues: parsed.error.flatten() }, { status: 400 });
  }

  let pixels: Uint8ClampedArray;
  let info: { width: number; height: number };
  try {
    const raw = readSegmentUpload(parsed.data.imageUrl) ?? await fetchImageSafely(parsed.data.imageUrl);
    const image = sharp(raw, { limitInputPixels: 40000000 }).toColourspace("srgb").ensureAlpha().resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: "inside", withoutEnlargement: true });
    const result = await image.raw().toBuffer({ resolveWithObject: true });
    pixels = new Uint8ClampedArray(result.data.buffer, result.data.byteOffset, result.data.length);
    info = result.info;
  } catch (err) {
    return NextResponse.json({ error: sanitizeApiError(err instanceof Error ? err.message : String(err)) }, { status: 400 });
  }

  const outcome = await runSalientSegmentationAsWorkerProcess(pixels, info.width, info.height, segmentationModelCacheDir());

  if (!outcome.ok) {
    const status = outcome.reason === "timeout" ? 504 : 502;
    return NextResponse.json({
      error: sanitizeApiError(outcome.error ?? "The segmentation worker failed."),
      reason: outcome.reason,
      advice: defaultFallbackAdvice(outcome),
    }, { status });
  }

  const maskPng = await sharp(Buffer.from(outcome.mask!), { raw: { width: info.width, height: info.height, channels: 1 } })
    .png().toBuffer();

  return NextResponse.json({
    model: "birefnet-salient",
    elapsedMs: outcome.elapsedMs,
    width: info.width,
    height: info.height,
    maskPngBase64: maskPng.toString("base64"),
  });
}
