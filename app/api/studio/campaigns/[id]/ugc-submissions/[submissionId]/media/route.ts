import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { createAdminClient } from "@/lib/supabase/admin";

const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "video/mp4", "video/webm", "video/quicktime"]);

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; submissionId: string }> }) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const input = z.object({ id: z.uuid(), submissionId: z.uuid() }).safeParse(await params);
  const unavailable = () => Response.json({ error: "Media not found." }, { status: 404 });
  if (!input.success) return unavailable();
  const { id, submissionId } = input.data;
  const path = `${id}/${submissionId}`;
  const { data: row } = await auth.supabase.from("studio_ugc_submissions").select("media_object_key")
    .match({ campaign_id: id, id: submissionId }).maybeSingle();
  if (row?.media_object_key !== path) return unavailable();
  const { data: blob } = await createAdminClient().storage.from("studio-ugc-private").download(path);
  if (!blob || !allowedTypes.has(blob.type)) return unavailable();
  return new Response(blob, { headers: {
    "Content-Type": blob.type,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
  } });
}
