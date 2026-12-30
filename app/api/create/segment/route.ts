import { segmentSource, loadSegmentSource } from "@/lib/create/segment-upload";
import { NextResponse } from "next/server";
import { z } from "zod";
import sharp from "sharp";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { sanitizeApiError } from "@/lib/sanitize-error";
import { autoSegmentAtPoint, autoSegmentPortrait } from "@/lib/create/segmentation-engine";

export const dynamic = "force-dynamic";

const MAX_DIMENSION = 2000; // real inference cost scales with pixel count; see D36 investigation

const bodySchema = z.object({
  imageUrl: segmentSource,
  mode: z.enum(["portrait", "point"]),
  point: z.object({ x: z.number().finite(), y: z.number().finite() }).optional(),
}).refine((v) => v.mode !== "point" || Boolean(v.point), { message: "A point is required for mode \"point\".", path: ["point"] });

/**
 * Automatic-segmentation entry point — Professional Photography and Imaging Studio's
 * Segmentation and Matting Engine (ledger D36). Produces an INITIAL mask the client applies
 * through the exact same manual cutout tools (wand/brush/feather) every hand-drawn mask already
 * uses — this route never bypasses that path, it only seeds it.
 *
 * mode "portrait" — MODNet, synchronous (sub-second to a few seconds on typical photo sizes).
 * mode "point" — SlimSAM, synchronous (a few seconds), the AI-assisted upgrade to the manual
 * magic-wand tool: one (x, y) click (in the ORIGINAL image's own pixel coordinates) selects one
 * object, returned with a real confidence score so a low-confidence suggestion can be surfaced
 * for review rather than silently trusted.
 *
 * BiRefNet (the slow, memory-heavy, highest-quality salient-object model) is deliberately NOT
 * reachable from this synchronous route — see /api/create/segment/salient-job for its real
 * background-job tier.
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
  const { imageUrl, mode, point } = parsed.data;

  try {
    const raw = await loadSegmentSource(imageUrl);
    const image = sharp(raw, { limitInputPixels: 40000000 }).toColourspace("srgb").ensureAlpha().resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: "inside", withoutEnlargement: true });
    const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
    const pixels = new Uint8ClampedArray(data.buffer, data.byteOffset, data.length);

    const result = mode === "portrait"
      ? await autoSegmentPortrait(pixels, info.width, info.height)
      : await autoSegmentAtPoint(pixels, info.width, info.height, point!.x, point!.y);

    // The mask travels back as a PNG (one grayscale channel is enough; the client already knows
    // how to turn a greyscale "kept" image into the same `Mask` byte array cutout-mask.ts uses).
    const maskPng = await sharp(Buffer.from(result.mask), { raw: { width: info.width, height: info.height, channels: 1 } })
      .png().toBuffer();

    return NextResponse.json({
      model: result.model,
      confidence: result.confidence ?? null,
      elapsedMs: result.elapsedMs,
      width: info.width,
      height: info.height,
      maskPngBase64: maskPng.toString("base64"),
    });
  } catch (err) {
    return NextResponse.json({ error: sanitizeApiError(err instanceof Error ? err.message : String(err)) }, { status: 502 });
  }
}
