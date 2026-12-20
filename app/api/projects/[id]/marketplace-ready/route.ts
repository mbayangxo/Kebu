import { NextResponse } from "next/server";
import { requireUser } from "@/lib/create/auth";
import { assertProjectEditorAccess, dbForProjectAccess } from "@/lib/create/project-access";
import { builderKcdView } from "@/lib/create/kcd-adapter/builder-view";
import { buildDefinitionFromProjectParts } from "@/lib/create/editor-definition";
import { checkMarketplaceReadiness } from "@/lib/create/marketplace-ready-checker";
import { parseSiteChrome } from "@/lib/create/site-chrome";
import type { PageRow, SectionRow } from "@/lib/create/kcd-adapter";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Read-only publish-readiness check for a draft project. Never writes anything — the
 * customer reviews `report.issues` and fixes manually, or asks Kebu AI to resolve the
 * `aiFixable` ones. Any seated collaborator (including a viewer) may run this.
 */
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
    select: "id, title, theme, seo, site_chrome, document_schema_version",
    action: "marketplace_ready",
    minimumRole: "viewer",
  });
  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  const db = dbForProjectAccess(supabase, access.via);
  const project = access.project;
  const operationProject = project.document_schema_version === "kcd-1";

  const pageColumns = operationProject
    ? "id, slug, title, sort_order, device_layouts, layout_version, order_key, kcd_unknown"
    : "id, slug, title, sort_order, device_layouts";
  const { data: pages, error: pagesError } = await db
    .from("project_pages")
    .select(pageColumns + ", parent_id")
    .eq("project_id", id)
    .order("sort_order", { ascending: true })
    .returns<PageRow[]>();
  if (pagesError) {
    return NextResponse.json({ error: "Could not load pages.", detail: sanitizeApiError(pagesError.message) }, { status: 500 });
  }

  const pageIds = (pages ?? []).map((p) => p.id);
  let sections: SectionRow[] = [];
  if (pageIds.length > 0) {
    const sectionColumns = operationProject
      ? "id, page_id, section_type, sort_order, props, parent_id, order_key, node_version, type_version"
      : "id, page_id, section_type, sort_order, props";
    let sectionQuery = db.from("project_sections").select(sectionColumns).in("page_id", pageIds).order("sort_order", { ascending: true });
    if (!operationProject) sectionQuery = sectionQuery.is("parent_id", null);
    const { data: sectionRows, error: sectionsError } = await sectionQuery.returns<SectionRow[]>();
    if (sectionsError) {
      return NextResponse.json({ error: "Could not load sections.", detail: sanitizeApiError(sectionsError.message) }, { status: 500 });
    }
    sections = sectionRows ?? [];
  }

  if (!pageIds.length) {
    return NextResponse.json({ error: "This project has no pages to check yet." }, { status: 422 });
  }

  const projectTitle = project.title ?? "Untitled";

  const view = builderKcdView({
    project: { id: project.id, title: projectTitle, theme: project.theme, seo: project.seo, document_schema_version: project.document_schema_version as string | null | undefined },
    siteChrome: parseSiteChrome(project.site_chrome),
    pages,
    sections,
  });

  const definition = view.ok
    ? view.definition
    : buildDefinitionFromProjectParts(
        { title: projectTitle, theme: project.theme as never, seo: project.seo as never },
        pages as unknown as Parameters<typeof buildDefinitionFromProjectParts>[1],
        sections as unknown as Parameters<typeof buildDefinitionFromProjectParts>[2],
      );

  const report = checkMarketplaceReadiness(definition);
  return NextResponse.json({ report });
}
