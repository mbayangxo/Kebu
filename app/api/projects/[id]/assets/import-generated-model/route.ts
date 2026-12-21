import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { readCompanyJson } from "@/lib/company/read-request";
import { requireUser } from "@/lib/create/auth";
import { assertProjectEditorAccess } from "@/lib/create/project-access";
import { modelUploadsEnabled } from "@/lib/create/site-asset-upload";
import { createServiceClient } from "@/lib/opportunity/admin";
import { downloadGeneratedModel, generatedModelAssetId } from "@/lib/studio/generated-model-import";

const request = z.object({ jobId: z.string().uuid() }).strict();
const json = (value: object, status = 200) => Response.json(value, {
  status, headers: { "Cache-Control": "private, no-store" },
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  if (!modelUploadsEnabled()) return json({ error: "Model storage is not enabled here." }, 503);

  const { id: projectId } = await params;
  const input = request.safeParse(await readCompanyJson(req, 1024));
  if (!input.success || !z.string().uuid().safeParse(projectId).success) {
    return json({ error: "Choose a project and a generated model." }, 400);
  }
  const editor = await assertProjectEditorAccess(auth.supabase, {
    userId: auth.user.id, email: auth.user.email, projectId, select: "id, owner_id", action: "asset.upload",
  });
  if (!editor) return json({ error: "Project not found." }, 404);

  const service = createServiceClient();
  if (!service) return json({ error: "Asset storage is unavailable." }, 503);

  const { jobId } = input.data;
  const { data: job, error: jobError } = await service.from("studio_ai_media_jobs")
    .select("result_url").eq("id", jobId).eq("owner_id", auth.user.id).eq("kind", "model").eq("state", "succeeded")
    .maybeSingle();
  if (jobError) return json({ error: "Could not load the generated model." }, 503);
  if (!job?.result_url) return json({ error: "Generated model not found." }, 404);

  const id = generatedModelAssetId(projectId, jobId);
  const path = `${editor.project.owner_id}/${projectId}/generated-${id}.glb`;
  const bucket = service.storage.from("site-assets");
  const { data: { publicUrl: url } } = bucket.getPublicUrl(path);
  const { data: existing, error: existingError } = await service.from("website_assets")
    .select("id").eq("id", id).eq("project_id", projectId).eq("url", url).maybeSingle();
  if (existingError) return json({ error: "Could not check the project library." }, 503);
  if (existing) return json({ url });

  let bytes: Buffer;
  try {
    bytes = await downloadGeneratedModel(job.result_url);
  } catch {
    return json({ error: "The generated file is unavailable or isn’t a valid self-contained GLB under 25 MB." }, 422);
  }
  const { error: uploadError } = await bucket.upload(path, bytes, { contentType: "model/gltf-binary", upsert: true });
  if (uploadError) return json({ error: "Could not store the generated model. Try again." }, 503);
  const { error: metadataError } = await service.from("website_assets").upsert({
    id, project_id: projectId, kind: "file", alt: "AI-generated 3D model", url, created_by: auth.user.id,
  }, { onConflict: "id", ignoreDuplicates: true });
  if (metadataError) return json({ error: "Could not add the model to the project library. Try again." }, 503);
  return json({ url }, 201);
}
