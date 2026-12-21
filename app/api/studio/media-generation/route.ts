import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { readCompanyJson } from "@/lib/company/read-request";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { createServiceClient } from "@/lib/opportunity/admin";
import { createClient } from "@/lib/supabase/server";
import { pollStudioMedia, studioMediaConfig, studioMediaKind, studioSourceImage, submitStudioMedia } from "@/lib/studio/fal-media";

const fields = "id, kind, state, result_url, created_at";
const request = z.object({
  key: z.string().uuid(),
  kind: studioMediaKind,
  prompt: z.string().trim().max(1800).default(""),
  image: z.string().max(3_400_000).optional(),
}).strict().refine((value) => value.kind === "model" ? Boolean(value.image) : Boolean(value.prompt) && !value.image);

const json = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

async function access() {
  const { data: { user } } = await (await createClient()).auth.getUser();
  if (!user) return { error: json({ error: "Sign in first." }, 401) };
  const config = studioMediaConfig(user.id);
  const admin = config && createServiceClient();
  if (!config || !admin) return { error: json({ error: "AI media is not enabled for this account." }, 503) };
  return { owner: user.id, admin, config };
}

export async function POST(req: Request) {
  const blocked = assertSameOriginMutation(req);
  if (blocked) return blocked;
  const account = await access();
  if ("error" in account) return account.error;
  if (Number(req.headers.get("content-length")) > 3_500_000) return json({ error: "File is too large." }, 413);
  const input = request.safeParse(await readCompanyJson(req, 3_500_000));
  if (!input.success) return json({ error: "Add a valid prompt or source image." }, 400);
  const { key, kind, prompt, image } = input.data;
  let source: Blob | undefined;
  try {
    if (image) source = studioSourceImage(image);
  } catch {
    return json({ error: "Choose a valid PNG or JPEG under 2.5 MB." }, 400);
  }

  const { admin, owner, config } = account;
  const fingerprint = createHash("sha256").update(JSON.stringify(input.data)).digest("hex");
  const { data, error } = await admin.rpc("reserve_studio_ai_media_job", {
    p_owner: owner, p_key: key, p_kind: kind, p_fingerprint: fingerprint, p_limit: config.limit,
  }).single<{ job_id: string; is_new: boolean }>();
  if (error?.code === "23505") return json({ error: "This request ID belongs to a different draft." }, 409);
  if (error?.code === "P0001") return json({ error: "The generation limit has been reached for the last 24 hours." }, 429);
  if (error || !data) return json({ error: "The media queue is unavailable." }, 503);
  if (!data.is_new) return json({ id: data.job_id }, 202);

  try {
    const provider_request_id = await submitStudioMedia(config.credentials, kind, prompt, source);
    const saved = await admin.from("studio_ai_media_jobs").update({ provider_request_id, state: "queued" }).eq("id", data.job_id).eq("owner_id", owner);
    if (saved.error) throw saved.error;
  } catch {
    await admin.from("studio_ai_media_jobs").update({ state: "uncertain" }).eq("id", data.job_id).eq("owner_id", owner).eq("state", "submitting");
  }
  return json({ id: data.job_id }, 202);
}

export async function GET(req: Request) {
  const account = await access();
  if ("error" in account) return account.error;
  const { admin, owner, config } = account;
  const id = new URL(req.url).searchParams.get("job");
  if (!id) {
    const { data, error } = await admin.from("studio_ai_media_jobs").select(fields).eq("owner_id", owner)
      .order("created_at", { ascending: false }).limit(20);
    return error ? json({ error: "Could not load media history." }, 503) : json({ jobs: data });
  }
  if (!z.string().uuid().safeParse(id).success) return json({ error: "Job not found." }, 404);
  const { data: job, error } = await admin.from("studio_ai_media_jobs").select("id, kind, state, result_url, created_at, provider_request_id")
    .eq("id", id).eq("owner_id", owner).maybeSingle();
  if (error) return json({ error: "Could not load this job." }, 503);
  if (!job) return json({ error: "Job not found." }, 404);
  const { provider_request_id, ...visible } = job;
  if (!provider_request_id || !["queued", "running"].includes(visible.state)) return json({ job: visible });

  try {
    const update = await pollStudioMedia(config.credentials, studioMediaKind.parse(visible.kind), provider_request_id);
    const { data: saved, error: saveError } = await admin.from("studio_ai_media_jobs").update(update)
      .eq("id", id).eq("owner_id", owner).eq("state", visible.state).select(fields).maybeSingle();
    if (saveError) throw saveError;
    return json({ job: saved ?? visible });
  } catch (error) {
    const status = typeof error === "object" && error && "status" in error ? Number(error.status) : 0;
    if ([400, 404, 410, 422].includes(status) || Date.now() - Date.parse(visible.created_at) > 24 * 60 * 60 * 1000) {
      const { data: failed } = await admin.from("studio_ai_media_jobs").update({ state: "failed" })
        .eq("id", id).eq("owner_id", owner).eq("state", visible.state).select(fields).maybeSingle();
      return json({ job: failed ?? visible });
    }
    return json({ error: "The provider did not return a result yet. Check this job again." }, 503);
  }
}
