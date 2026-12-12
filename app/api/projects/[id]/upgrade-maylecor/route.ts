import { NextResponse } from "next/server";
import { requireUser } from "@/lib/create/auth";
import { projectUsesMaylecorRussianLayout } from "@/lib/create/maylecor-russian-hero";
import { upgradeMaylecorPortfolioProject } from "@/lib/create/upgrade-portfolio-maylecor";
import { assertProjectEditorAccess, dbForProjectAccess } from "@/lib/create/project-access";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Repair May Lecor home → Russian cutouts + motion pages (fixes black builder). */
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
    action: "upgrade-maylecor",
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

  if (!projectUsesMaylecorRussianLayout(project.description as string | null | undefined, sectionTypes)) {
    return NextResponse.json({ error: "Not a May Lecor Russian layout project." }, { status: 403 });
  }

  const result = await upgradeMaylecorPortfolioProject(db, projectId);
  return NextResponse.json(result);
}
