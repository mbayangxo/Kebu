import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { assertProjectEditorAccess, dbForProjectAccess } from "@/lib/create/project-access";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

const provider = z.enum(["instagram","tiktok","youtube","whatsapp","maps","analytics","custom"]);
const connectionSchema = z.object({
  provider,
  label: z.string().trim().max(80).default(""),
  status: z.enum(["configured","needs_auth","connected","disabled","error"]).default("configured"),
  publicConfig: z.record(z.string(), z.union([z.string().max(1000), z.number(), z.boolean(), z.null()])).default({}),
});

// `site_connections` rows are keyed by the project's real `owner_id`, not the caller — a
// collaborator must read/write against the project's actual owner, never their own id,
// or they'd see nothing (reads) or create orphaned duplicate rows (writes).
async function projectOwnerAccess(supabase: Parameters<typeof assertProjectEditorAccess>[0], userId: string, email: string | null | undefined, projectId: string) {
  const access = await assertProjectEditorAccess(supabase, {
    userId,
    email,
    projectId,
    select: "id, owner_id",
    action: "connections",
  });
  if (!access) return null;
  return { db: dbForProjectAccess(supabase, access.via), ownerId: String(access.project.owner_id) };
}

export async function GET(req: Request, { params }: Params) {
  const limited = builderRateLimit(req); if (limited) return limited;
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  const { id } = await params;
  const access = await projectOwnerAccess(auth.supabase, auth.user.id, auth.user.email, id);
  if (!access) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  const { data, error } = await access.db.from("site_connections").select("id,provider,label,status,public_config,updated_at").eq("project_id", id).eq("owner_id", access.ownerId).order("provider");
  if (error) return NextResponse.json({ error: "Could not load connections." }, { status: 500 });
  return NextResponse.json({ connections: data ?? [] });
}

export async function PUT(req: Request, { params }: Params) {
  const limited = builderRateLimit(req); if (limited) return limited;
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  const { id } = await params;
  const access = await projectOwnerAccess(auth.supabase, auth.user.id, auth.user.email, id);
  if (!access) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  const body = await req.json().catch(() => null);
  const parsed = connectionSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid connection.", issues: parsed.error.flatten() }, { status: 400 });
  const { data, error } = await access.db.from("site_connections").upsert({
    project_id:id, owner_id:access.ownerId, provider:parsed.data.provider, label:parsed.data.label,
    status:parsed.data.status, public_config:parsed.data.publicConfig, updated_at:new Date().toISOString(),
  }, { onConflict:"project_id,provider" }).select("id,provider,label,status,public_config,updated_at").single();
  if (error || !data) return NextResponse.json({ error: "Could not save connection." }, { status: 500 });
  return NextResponse.json({ connection:data });
}

export async function DELETE(req: Request, { params }: Params) {
  const limited = builderRateLimit(req); if (limited) return limited;
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  const { id } = await params;
  const access = await projectOwnerAccess(auth.supabase, auth.user.id, auth.user.email, id);
  if (!access) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  const body = await req.json().catch(() => null) as { provider?: string } | null;
  const parsed = provider.safeParse(body?.provider);
  if (!parsed.success) return NextResponse.json({ error: "Invalid provider." }, { status: 400 });
  const { error } = await access.db.from("site_connections").delete().eq("project_id",id).eq("owner_id",access.ownerId).eq("provider",parsed.data);
  if (error) return NextResponse.json({ error: "Could not remove connection." }, { status: 500 });
  return NextResponse.json({ ok:true });
}
