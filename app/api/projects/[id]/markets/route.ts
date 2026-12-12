import { NextResponse } from "next/server";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { assertProjectEditorAccess, dbForProjectAccess } from "@/lib/create/project-access";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Merchant: get market configuration (stored in seo.markets). */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;

  const access = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId,
    select: "id, seo",
    action: "markets-get",
    minimumRole: "viewer",
  });

  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const project = access.project;

  const seo = (project.seo && typeof project.seo === "object" ? project.seo : {}) as Record<string, unknown>;
  const markets = seo.markets && typeof seo.markets === "object" ? seo.markets : {};

  return NextResponse.json({ settings: { markets } });
}

/** Merchant: save market configuration (stores in seo.markets). */
export async function PATCH(req: Request, { params }: Params) {
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const markets = (body && typeof body === "object" && "markets" in body)
    ? (body as { markets: unknown }).markets
    : null;

  if (!markets || typeof markets !== "object") {
    return NextResponse.json({ error: "markets object required." }, { status: 400 });
  }

  const access = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId,
    select: "id, seo",
    action: "markets-patch",
  });

  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const project = access.project;
  const db = dbForProjectAccess(supabase, access.via);

  const currentSeo = (project.seo && typeof project.seo === "object" ? project.seo : {}) as Record<string, unknown>;
  const nextSeo = { ...currentSeo, markets };

  const { error: updateError } = await db
    .from("projects")
    .update({ seo: nextSeo, updated_at: new Date().toISOString() })
    .eq("id", projectId);

  if (updateError) {
    return NextResponse.json({ error: sanitizeApiError(updateError.message) }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
