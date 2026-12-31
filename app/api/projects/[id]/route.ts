import { NextResponse } from "next/server";
import { requireUser, logCreate } from "@/lib/create/auth";
import { computePublishState } from "@/lib/create/publish-state";
import {
  assertProjectEditorAccess,
  dbForProjectAccess,
} from "@/lib/create/project-access";
import { deriveSiteChrome, parseSiteChrome } from "@/lib/create/site-chrome";
import { builderRenderPath } from "@/lib/create/kcd-render-flag";
import type { PageRow, SectionRow } from "@/lib/create/kcd-adapter";
import { sanitizeApiError } from "@/lib/sanitize-error";

type Params = { params: Promise<{ id: string }> };

/** Load one owned project (or support-admin assist) with pages and sections. */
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
    select:
      "id, title, project_type, status, created_at, updated_at, owner_id, business_id, subdomain, theme, source, category, description, locale, country_code, published_at, seo, site_chrome, site_password_enabled, site_password_hash, site_visibility, site_launch_at, site_visibility_message, document_schema_version, yande_customer_agent_enabled, ai_enabled",
    action: "get",
    // Reading the Builder/project data is allowed for any seated collaborator, including a
    // read-only "viewer" — only mutation routes require the "editor" default minimum.
    minimumRole: "viewer",
  });

  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  const db = dbForProjectAccess(supabase, access.via);
  const project = access.project;

  // Template upgrades are explicit actions. Reading a draft must preserve owner edits.
  const operationProject = project.document_schema_version === "kcd-1";

  // Keep S4 read-only KCD rendering compatible while page operations remain gated.
  const pageProtocol = operationProject ? await db.rpc("kcd_operation_protocol") : null;
  const pageExtensions = pageProtocol?.error == null && [3, 4].includes(pageProtocol?.data);
  const pageColumns: string = operationProject ? "id, slug, title, sort_order, device_layouts, layout_version, created_at, updated_at" + (pageExtensions ? ", order_key, kcd_unknown" : "") : "id, slug, title, sort_order, device_layouts, created_at, updated_at";
  const { data: pages, error: pagesError } = await db
    .from("project_pages")
    .select(pageColumns + ", parent_id")
    .eq("project_id", id)
    .order("sort_order", { ascending: true })
    .returns<Array<PageRow & { created_at?: string; updated_at?: string }>>();

  if (pagesError) {
    logCreate("projects.get_pages_failed", {
      userId: user.id,
      projectId: id,
      message: pagesError.message,
    });
    return NextResponse.json({ error: "Could not load pages.", detail: sanitizeApiError(pagesError.message) }, { status: 500 });
  }

  const pageIds = (pages ?? []).map((p) => p.id);
  let sections: Array<Record<string, unknown>> = [];
  if (pageIds.length > 0) {
    const sectionColumns: string = operationProject ? "id, page_id, section_type, sort_order, props, parent_id, order_key, node_version, type_version, created_at, updated_at" : "id, page_id, section_type, sort_order, props, created_at, updated_at";
    let sectionQuery = db
      .from("project_sections")
      .select(sectionColumns)
      .in("page_id", pageIds)
      .order("sort_order", { ascending: true });
    if (!operationProject) sectionQuery = sectionQuery.is("parent_id", null);
    const { data: sectionRows, error: sectionsError } = await sectionQuery.returns<Array<SectionRow & Record<string, unknown>>>();

    if (sectionsError) {
      return NextResponse.json(
        { error: "Could not load sections.", detail: sanitizeApiError(sectionsError.message) },
        { status: 500 },
      );
    }
    sections = sectionRows ?? [];
  }

  const homePage = (pages ?? []).find((p) => p.slug === "home") ?? pages?.[0];
  let homeSections: Array<{ section_type: string; props: unknown }> = [];
  if (homePage) {
    homeSections = sections
      .filter((s) => s.page_id === homePage.id)
      .map((s) => ({ section_type: String(s.section_type), props: s.props }));
  }
  const allTypes = sections.map((s) => String(s.section_type));
  const siteChrome = deriveSiteChrome(
    project.site_chrome,
    homeSections,
    String(project.title ?? "My site"),
    allTypes,
  );

  const { data: liveDeployment } = await db
    .from("deployments")
    .select("published_at, public_path")
    .eq("project_id", id)
    .eq("status", "live")
    .order("published_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const publishState = computePublishState({
    projectUpdatedAt: String(project.updated_at ?? ""),
    pages: pages ?? [],
    sections,
    liveDeployment: liveDeployment
      ? { published_at: liveDeployment.published_at, public_path: liveDeployment.public_path }
      : null,
  });

  const { owner_id: _, site_password_hash: __, ...safeProject } = project as typeof project & { site_password_hash?: string | null };
  void _;
  void __;
  const canEdit = access.via !== "member" || access.role !== "viewer";
  return NextResponse.json({
    project: {
      ...safeProject,
      site_password_set: Boolean((project as { site_password_hash?: string | null }).site_password_hash),
    },
    pages: pages ?? [],
    sections,
    siteChrome: parseSiteChrome(siteChrome),
    renderPath: builderRenderPath(id),
    publishState,
    supportAssist: access.via === "support",
    collaboratorRole: access.via === "member" ? access.role ?? null : null,
    canEdit,
    productDraftScope: canEdit && access.via !== "support"
      ? { userId: user.id, businessId: project.business_id ?? null }
      : null,
    draftSeedSynced: false,
    draftSeedDetail: null,
  });
}

/** Delete a project (and cascade its pages + sections via DB FK). */
export async function DELETE(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id } = await params;

  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  // Whole-project deletion is owner-only. Support/team editor access must never
  // escalate into destructive account-level authority through the service role.
  const { data: ownedProject, error: ownerError } = await supabase
    .from("projects")
    .select("id")
    .eq("id", id)
    .eq("owner_id", user.id)
    .maybeSingle();

  if (ownerError) {
    return NextResponse.json({ error: "Could not verify project ownership." }, { status: 500 });
  }
  if (!ownedProject) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  const { error } = await supabase.from("projects").delete().eq("id", id).eq("owner_id", user.id);

  if (error) {
    logCreate("projects.delete_failed", { userId: user.id, projectId: id, message: error.message });
    return NextResponse.json({ error: "Could not delete project.", detail: sanitizeApiError(error.message) }, { status: 500 });
  }

  logCreate("projects.deleted", { userId: user.id, projectId: id });
  return NextResponse.json({ ok: true });
}
