import { NextResponse } from "next/server";
import { requireUser, logCreate } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { projectShopOpened, withShopOpened } from "@/lib/create/site-shop";
import { assertProjectEditorAccess, dbForProjectAccess } from "@/lib/create/project-access";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Open Shop for this website project — separate from the site itself.
 * Persists seo.commerce.shopOpened. Does not auto-add products to the website.
 */
export async function POST(req: Request, { params }: Params) {
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id } = await params;

  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  const access = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId: id,
    select: "id, owner_id, title, seo",
    action: "shop-open",
  });

  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const project = access.project;
  const db = dbForProjectAccess(supabase, access.via);

  if (projectShopOpened(project.seo)) {
    return NextResponse.json({
      ok: true,
      alreadyOpen: true,
      shopOpened: true,
      shopUrl: `/shop/${id}`,
    });
  }

  const nextSeo = withShopOpened(project.seo, String(project.title ?? "My website"));
  const { error } = await db
    .from("projects")
    .update({ seo: nextSeo, updated_at: new Date().toISOString() })
    .eq("id", id);

  if (error) {
    logCreate("shop.open_failed", { userId: user.id, projectId: id, message: error.message });
    return NextResponse.json({ error: "Could not open shop." }, { status: 500 });
  }

  logCreate("shop.opened", { userId: user.id, projectId: id });
  return NextResponse.json({
    ok: true,
    alreadyOpen: false,
    shopOpened: true,
    shopUrl: `/shop/${id}`,
    shopOpenedAt: nextSeo.commerce?.shopOpenedAt ?? null,
  });
}

export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id } = await params;

  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  const access = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId: id,
    select: "id, seo",
    action: "shop-open-status",
    minimumRole: "viewer",
  });

  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  return NextResponse.json({
    shopOpened: projectShopOpened(access.project.seo),
    shopUrl: `/shop/${id}`,
  });
}
