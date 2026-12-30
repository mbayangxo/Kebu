import { NextResponse } from "next/server";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser, logCreate } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { z } from "zod";
import { sniffStudioMedia } from "@/lib/studio/media-signature";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

const IMAGE_MAX = 5 * 1024 * 1024;
const VIDEO_MAX = 25 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const VIDEO_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime"]);

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { user } = auth;
  const campaign = z.uuid().safeParse((await params).id);
  if (!campaign.success) return NextResponse.json({ error: "Invalid campaign." }, { status: 400 });
  if (!user.email || !user.email_confirmed_at) {
    return NextResponse.json({ error: "Verify your invited email before submitting." }, { status: 403 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart form data." }, { status: 400 });
  }

  const input = z.object({
    invite: z.uuid(),
    name: z.string().trim().max(120),
    contact: z.string().trim().max(200),
    consent: z.literal("yes"),
  }).safeParse({
    invite: form.get("invite"), name: form.get("name") ?? "", contact: form.get("contact") ?? "", consent: form.get("consent"),
  });
  if (!input.success) return NextResponse.json({ error: "An invitation and explicit consent are required." }, { status: 400 });
  const admin = createAdminClient();
  const { data: invitation, error: lookupError } = await admin.from("studio_ugc_invitations").select("id")
    .eq("id", input.data.invite).eq("campaign_id", campaign.data)
    .eq("invited_email", user.email.toLowerCase()).gt("expires_at", new Date().toISOString())
    .is("used_at", null).is("revoked_at", null).maybeSingle();
  if (lookupError) return NextResponse.json({ error: "Invitation lookup is unavailable." }, { status: 503 });
  if (!invitation) return NextResponse.json({ error: "Invitation unavailable for this account." }, { status: 404 });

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
  const id = crypto.randomUUID();
  const path = `${campaign.data}/${id}`;
  const bucket = admin.storage.from("studio-ugc-private");
  const { error: uploadError } = await bucket.upload(path, bytes, { contentType: detected, upsert: false });
  if (uploadError) {
    logCreate("studio.ugc_upload_failed", { userId: user.id, message: uploadError.message });
    return NextResponse.json({ error: sanitizeApiError(uploadError.message, "Upload failed.") }, { status: 503 });
  }

  const accepted = await admin.rpc("accept_studio_ugc_invitation", {
    p_invitation: input.data.invite, p_campaign: campaign.data, p_submitter: user.id,
    p_email: user.email, p_submission: id, p_name: input.data.name,
    p_contact: input.data.contact, p_object: path, p_kind: isVideo ? "video" : "image",
  });
  if (accepted.error || accepted.data !== id) {
    // An ambiguous network failure may have committed the submission. Keep
    // its bytes unless a successful read confirms the row is absent.
    const saved = await admin.from("studio_ugc_submissions").select("id").eq("id", id).maybeSingle();
    if (saved.data?.id === id) return NextResponse.json({ id }, { status: 201 });
    if (!saved.error) {
      const cleanup = await bucket.remove([path]);
      if (cleanup.error) logCreate("studio.ugc_cleanup_failed", { userId: user.id, message: cleanup.error.message });
    }
    return NextResponse.json({ error: "The invitation could not be redeemed." }, { status: accepted.error ? 503 : 409 });
  }
  return NextResponse.json({ id }, { status: 201 });
}
