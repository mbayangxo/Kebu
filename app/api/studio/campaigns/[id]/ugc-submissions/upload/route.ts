import { NextResponse } from "next/server";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser, logCreate } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { createServiceClient } from "@/lib/opportunity/admin";
import { sniffStudioMedia } from "@/lib/studio/media-signature";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

const IMAGE_MAX = 5 * 1024 * 1024;
const VIDEO_MAX = 25 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const VIDEO_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime"]);

/**
 * A real upload endpoint for a UGC submission's own media — deliberately separate from
 * app/api/studio/upload (which requires edit access to a specific *design* the business owns,
 * a real estate a random submitter never has). Gated only by "the caller has their own Kebu
 * account" + the existing rate limit — no design/campaign ownership required, since the whole
 * point is that the submitter isn't the owner. Still NOT a public/anonymous endpoint — see
 * lib/studio/ugc-submissions.ts's module doc for why that's a deliberately separate, bigger,
 * not-yet-attempted piece. Reuses the exact same content-sniffing validation
 * (lib/studio/media-signature.ts) and storage bucket as the existing upload route — the real
 * file-safety check is not duplicated with different rules.
 */
export async function POST(req: Request) {
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart form data." }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: "Choose a photo or video to submit." }, { status: 400 });
  }

  const mime = (file.type || "").toLowerCase();
  const isVideo = VIDEO_TYPES.has(mime);
  const isImage = IMAGE_TYPES.has(mime);
  if (!isVideo && !isImage) {
    return NextResponse.json({ error: "Use JPG/PNG/WebP/GIF for a photo, or MP4/WebM/MOV for a short video." }, { status: 400 });
  }

  const maxBytes = isVideo ? VIDEO_MAX : IMAGE_MAX;
  if (file.size > maxBytes) {
    return NextResponse.json(
      { error: isVideo ? "Video is too large (max 25 MB). Compress or trim first." : "Image is too large (max 5 MB)." },
      { status: 400 },
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = sniffStudioMedia(bytes, mime);
  if (!detected || (isImage && !detected.startsWith("image/")) || (isVideo && !detected.startsWith("video/"))) {
    return NextResponse.json({ error: "File contents do not match a supported media format." }, { status: 400 });
  }
  const mediaExtensions: Record<string, string> = {
    "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
    "video/mp4": mime === "video/quicktime" ? "mov" : "mp4", "video/webm": "webm",
  };
  const ext = mediaExtensions[detected];
  if (!ext) return NextResponse.json({ error: "Unsupported media format." }, { status: 400 });

  const path = `${user.id}/ugc-submissions/${crypto.randomUUID()}.${ext}`;
  let uploadClient = supabase;
  try {
    const service = createServiceClient();
    if (service) uploadClient = service;
  } catch {
    /* fall back to user client */
  }

  const { error: upErr } = await uploadClient.storage.from("site-assets").upload(path, bytes, {
    contentType: detected,
    upsert: false,
  });
  if (upErr) {
    logCreate("studio.ugc_upload_failed", { userId: user.id, message: upErr.message });
    const m = upErr.message.toLowerCase();
    return NextResponse.json(
      { error: m.includes("bucket") ? "Media storage is not set up. Apply migration 023 (site-assets)." : sanitizeApiError(upErr.message, "Upload failed.") },
      { status: 500 },
    );
  }

  const { data: pub } = uploadClient.storage.from("site-assets").getPublicUrl(path);
  if (!pub.publicUrl) {
    return NextResponse.json({ error: "Upload saved but no public URL was returned." }, { status: 500 });
  }

  return NextResponse.json({ mediaUrl: pub.publicUrl, mediaKind: isVideo ? "video" : "image" });
}
