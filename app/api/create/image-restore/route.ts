import { segmentSource, loadSegmentSource } from "@/lib/create/segment-upload";
import { NextResponse } from "next/server";
import { z } from "zod";
import sharp from "sharp";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { sanitizeApiError } from "@/lib/sanitize-error";
import { imageUpscaleModelCacheDir } from "@/lib/create/image-upscale-core";
import { defaultUpscaleFallbackAdvice, runImageUpscaleAsWorkerProcess } from "@/lib/create/image-upscale-worker-process";

export const dynamic = "force-dynamic";
// Real-world-measured (Swin2SR, this sandbox's CPU): ~70s for a 620x420 input, worse at larger
// sizes — the same real-process-isolation reasoning as app/api/create/segment/salient/route.ts
// applies here unchanged: this spawns a real separate OS process
// (lib/create/image-upscale-worker-process.ts) so a kill there cannot crash this route or anyone
// else's concurrent request.
export const maxDuration = 150;

// 2x super-resolution on anything larger than this gets expensive fast on CPU and the source
// photo is already large enough that upscaling further is rarely the real need — restore is for
// genuinely small/soft originals, not already-large photos.
const MAX_INPUT_DIMENSION = 900;

const bodySchema = z.object({ imageUrl: segmentSource });

/**
 * Real, locally-run 2x photo restore/upscale — no paid API, no live provider (ledger: Builder
 * image-quality directive, 2026-12-31). Same three distinct failure reasons as the segmentation
 * route, never collapsed into one generic error.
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
    const raw = await loadSegmentSource(parsed.data.imageUrl);
    const image = sharp(raw, { limitInputPixels: 40000000 }).toColourspace("srgb").ensureAlpha()
      .resize({ width: MAX_INPUT_DIMENSION, height: MAX_INPUT_DIMENSION, fit: "inside", withoutEnlargement: true });
    const result = await image.raw().toBuffer({ resolveWithObject: true });
    pixels = new Uint8ClampedArray(result.data.buffer, result.data.byteOffset, result.data.length);
    info = result.info;
  } catch (err) {
    return NextResponse.json({ error: sanitizeApiError(err instanceof Error ? err.message : String(err)) }, { status: 400 });
  }

  const outcome = await runImageUpscaleAsWorkerProcess(pixels, info.width, info.height, imageUpscaleModelCacheDir());

  if (!outcome.ok) {
    const status = outcome.reason === "capacity" ? 503 : outcome.reason === "timeout" ? 504 : 502;
    return NextResponse.json({
      error: sanitizeApiError(outcome.error ?? "The restore worker failed."),
      reason: outcome.reason,
      advice: defaultUpscaleFallbackAdvice(outcome),
    }, { status });
  }

  const outPng = await sharp(Buffer.from(outcome.pixels!), { raw: { width: outcome.width!, height: outcome.height!, channels: 4 } })
    .png().toBuffer();

  return NextResponse.json({
    model: "swin2sr-classical-sr-x2",
    elapsedMs: outcome.elapsedMs,
    width: outcome.width,
    height: outcome.height,
    imagePngBase64: outPng.toString("base64"),
  });
}
