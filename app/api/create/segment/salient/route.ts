import { NextResponse } from "next/server";
import { z } from "zod";
import sharp from "sharp";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { sanitizeApiError } from "@/lib/sanitize-error";
import { runSalientSegmentationInWorker } from "@/lib/create/segmentation-engine";

export const dynamic = "force-dynamic";
// BiRefNet is real-world-measured at ~20s per image on CPU (see the D36 investigation) — well
// past Next's default route timeout. Each invocation of this route IS this model's real "own
// process/worker" isolation in this app's actual (serverless) deployment model: a platform like
// Vercel runs every function invocation in its own isolated process/container by default, so a
// BiRefNet OOM here (real-world-reproduced running two images back-to-back in one process during
// the investigation) takes down only this one request, never a shared long-lived server. A
// standalone child-process worker script was tried first and abandoned: this repo's own Node
// scripts never import a lib/*.ts module directly (confirmed — none of them do), because plain
// Node's ESM resolver, unlike Next's bundler, requires explicit file extensions on every relative
// import; fighting that convention for one script was worse than relying on the real isolation
// the deployment platform already provides. If this app is ever hosted as one long-running Node
// process instead of per-invocation serverless functions, THAT is the point a real dedicated
// worker-process pool becomes necessary — an explicitly open hosting/infra decision, not solved
// speculatively here.
export const maxDuration = 60;

const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const MAX_DIMENSION = 1600; // BiRefNet's own real cost scales sharply with pixel count

const bodySchema = z.object({ imageUrl: z.string().trim().url().max(2000) });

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
 * BiRefNet's real, explicit async/background-job tier (ledger D36): the UI calling this MUST
 * show a real "processing" state (this genuinely takes ~20s, not instant), never a spinner
 * pretending otherwise. Real-world-verified to find nothing useful on scenes with no single
 * dominant subject (architecture) — callers should route those through
 * /api/create/segment (mode "point", SlimSAM) instead, not this route.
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

  try {
    const raw = await fetchImageSafely(parsed.data.imageUrl);
    const image = sharp(raw).ensureAlpha().resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: "inside", withoutEnlargement: true });
    const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
    const pixels = new Uint8ClampedArray(data.buffer, data.byteOffset, data.length);

    const result = await runSalientSegmentationInWorker(pixels, info.width, info.height);
    const maskPng = await sharp(Buffer.from(result.mask), { raw: { width: info.width, height: info.height, channels: 1 } })
      .png().toBuffer();

    return NextResponse.json({
      model: result.model,
      elapsedMs: result.elapsedMs,
      width: info.width,
      height: info.height,
      maskPngBase64: maskPng.toString("base64"),
    });
  } catch (err) {
    return NextResponse.json({ error: sanitizeApiError(err instanceof Error ? err.message : String(err)) }, { status: 502 });
  }
}
