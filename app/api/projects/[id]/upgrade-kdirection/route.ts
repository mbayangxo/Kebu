import { NextResponse } from "next/server";
import { requireUser } from "@/lib/create/auth";
import { projectUsesKdirectionLayout } from "@/lib/create/kdirection-local-assets";
import { upgradeKdirectionPortfolioProject } from "@/lib/create/upgrade-portfolio-kdirection";
import { assertProjectEditorAccess, dbForProjectAccess } from "@/lib/create/project-access";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Repair K-Direction → Wix canvas + local collage (fixes black builder from Wix CDN 403). */
export async function POST(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;

  const access = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId,
    select: "id, owner_id, description",
    action: "upgrade-kdirection",
  });

  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const project = access.project;
  const db = dbForProjectAccess(supabase, access.via);

  const { data: pages } = await db.from("project_pages").select("id").eq("project_id", projectId);
  const pageIds = (pages ?? []).map((p) => p.id);
  let sectionTypes: string[] = [];
  if (pageIds.length) {
    const { data: sections } = await db
      .from("project_sections")
      .select("section_type")
      .in("page_id", pageIds);
    sectionTypes = (sections ?? []).map((s) => s.section_type);
  }

  if (!projectUsesKdirectionLayout(project.description as string | null | undefined, sectionTypes)) {
    return NextResponse.json({ error: "Not a K-Direction layout project." }, { status: 403 });
  }

  const result = await upgradeKdirectionPortfolioProject(db, projectId);
  return NextResponse.json(result);
}
