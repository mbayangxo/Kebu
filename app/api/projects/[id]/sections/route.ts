import { rejectLegacySectionWrite } from "@/lib/create/kcd-write-guard";
import { NextResponse } from "next/server";
import { requireUser, logCreate } from "@/lib/create/auth";
import { sectionTypeSchema } from "@/lib/create/website-schema";
import { defaultSectionProps } from "@/lib/create/section-defaults";
import { builderRateLimit } from "@/lib/api-guard";
import {
  assertProjectEditorAccess,
  dbForProjectAccess,
} from "@/lib/create/project-access";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { applyInsertBump, nextSortOrderAfter } from "@/lib/create/section-insert";
import {
  parseSiteChrome,
  patchSiteChromePart,
} from "@/lib/create/site-chrome";
import { z } from "zod";
import { sectionPropsForSave } from "@/lib/create/section-props-boundary";
import { sanitizeApiError } from "@/lib/sanitize-error";


export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const addSectionSchema = z.object({
  type: sectionTypeSchema.default("hero"),
  props: z.record(z.string(), z.unknown()).optional(),
});

const patchSectionSchema = z.object({
  sectionId: z.string().uuid(),
  props: z.record(z.string(), z.unknown()).optional(),
  sortOrder: z.number().int().min(0).optional(),
  action: z.enum(["update", "reorder"]).optional(),
});

const deleteSchema = z.object({
  sectionId: z.string().uuid(),
});

const addSectionBodySchema = addSectionSchema.extend({
  pageSlug: z.string().trim().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(60).optional(),
  /** B8: insert after this section id (omit = append). Null top handled client-side as omit + reorder. */
  insertAfterSectionId: z.string().uuid().nullable().optional(),
});

async function requireProjectDb(
  supabase: Awaited<ReturnType<typeof import("@/lib/supabase/server").createClient>>,
  user: { id: string; email?: string },
  projectId: string,
  action: string,
) {
  const access = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId,
    action,
    select: "id, owner_id, title, subdomain, business_id, document_schema_version",
  });
  if (!access) return null;
  return { access, db: dbForProjectAccess(supabase, access.via) };
}

export async function POST(req: Request, { params }: Params) {
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;

  if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  const gate = await requireProjectDb(supabase, user, projectId, "sections.add");
  if (!gate) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  const blocked = rejectLegacySectionWrite(gate.access.project);
  if (blocked) return blocked;
  const { db } = gate;

  let body: unknown = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  // Backward compatible: empty body → hero
  const parsed = addSectionBodySchema.safeParse(
    body && Object.keys(body as object).length ? body : { type: "hero" },
  );
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input.", issues: parsed.error.flatten() }, { status: 400 });
  }

  const type = parsed.data.type;
  // Same save boundary as PATCH and Undo/Redo: a duplicated section keeps its validated extension
  // keys (_visibility, _motion, …) and unsafe content is rejected.
  const checkedProps = sectionPropsForSave(type, { ...defaultSectionProps(type), ...(parsed.data.props ?? {}) });
  if (!checkedProps.ok) {
    return NextResponse.json({ error: checkedProps.error, issues: checkedProps.issues }, { status: 400 });
  }

  const pageSlug = parsed.data.pageSlug ?? "home";
  const { data: page } = await db
    .from("project_pages")
    .select("id")
    .eq("project_id", projectId)
    .eq("slug", pageSlug)
    .maybeSingle();

  if (!page) {
    return NextResponse.json({ error: `Page "${pageSlug}" not found on this project.` }, { status: 404 });
  }

  const { data: existing } = await db
    .from("project_sections")
    .select("id, sort_order")
    .is("parent_id", null) // 3C: 3B readers see page-root sections only
    .eq("page_id", page.id)
    .order("sort_order", { ascending: true });

  const siblings = (existing ?? []).map((r) => ({ id: r.id, sort_order: r.sort_order ?? 0 }));

  let nextOrder: number;
  /** Siblings moved down by an insert — returned so the Builder applies the same positions. */
  const shifted: { id: string; sort_order: number }[] = [];
  if (parsed.data.insertAfterSectionId === undefined) {
    nextOrder = siblings.length ? Math.max(...siblings.map((s) => s.sort_order)) + 1 : 0;
  } else {
    const { insertOrder, bumpFrom } = nextSortOrderAfter(parsed.data.insertAfterSectionId, siblings);
    if (bumpFrom !== null) {
      const bumped = applyInsertBump(siblings, bumpFrom);
      for (const row of bumped) {
        const original = siblings.find((s) => s.id === row.id);
        if (original && original.sort_order !== row.sort_order) {
          await db.from("project_sections").update({ sort_order: row.sort_order }).eq("id", row.id);
          shifted.push({ id: row.id, sort_order: row.sort_order });
        }
      }
    }
    nextOrder = insertOrder;
  }

  const { data: section, error } = await db
    .from("project_sections")
    .insert({
      page_id: page.id,
      section_type: type,
      sort_order: nextOrder,
      props: checkedProps.props,
    })
    .select("id, page_id, section_type, sort_order, props, created_at, updated_at")
    .single();

  if (error || !section) {
    logCreate("sections.add_failed", { userId: user.id, projectId, message: error?.message });
    return NextResponse.json({ error: "Could not add section.", detail: sanitizeApiError(error?.message) }, { status: 500 });
  }

  await db.from("projects").update({ updated_at: new Date().toISOString() }).eq("id", projectId);

  if (type === "navigation" || type === "footer") {
    const { data: proj } = await db.from("projects").select("site_chrome, title").eq("id", projectId).maybeSingle();
    let chrome = parseSiteChrome(proj?.site_chrome);
    if (!chrome.header && !chrome.footer) {
      chrome = { ...chrome, enabled: true };
    }
    chrome = patchSiteChromePart(
      { ...chrome, enabled: true },
      type === "navigation" ? "header" : "footer",
      checkedProps.props,
    );
    await db.from("projects").update({ site_chrome: chrome }).eq("id", projectId);
  }

  return NextResponse.json({ section, shifted }, { status: 201 });
}

export async function PATCH(req: Request, { params }: Params) {
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;

  if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  const gate = await requireProjectDb(supabase, user, projectId, "sections.patch");
  if (!gate) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  const blocked = rejectLegacySectionWrite(gate.access.project);
  if (blocked) return blocked;
  const { db } = gate;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = patchSectionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input.", issues: parsed.error.flatten() }, { status: 400 });
  }

  const { sectionId } = parsed.data;

  const { data: sectionRow } = await db
    .from("project_sections")
    .select("id, page_id, section_type, props, sort_order")
    .is("parent_id", null) // 3C: 3B readers see page-root sections only
    .eq("id", sectionId)
    .maybeSingle();

  if (!sectionRow) return NextResponse.json({ error: "Section not found." }, { status: 404 });

  const { data: pageRow } = await db
    .from("project_pages")
    .select("id, project_id")
    .eq("id", sectionRow.page_id)
    .maybeSingle();

  if (!pageRow || pageRow.project_id !== projectId) {
    return NextResponse.json({ error: "Section not found." }, { status: 404 });
  }

  const update: Record<string, unknown> = {};
  if (typeof parsed.data.sortOrder === "number") {
    update.sort_order = parsed.data.sortOrder;
  }
  if (parsed.data.props) {
    const type = sectionTypeSchema.parse(sectionRow.section_type);
    // Patches merge into stored props, so an absent key can never clear one; the shared save
    // boundary then validates the complete result (and treats `deviceOverrides: null` as
    // "Reset to Auto", including a null stored earlier by an Undo/Redo snapshot).
    const checked = sectionPropsForSave(type, {
      ...(typeof sectionRow.props === "object" && sectionRow.props ? sectionRow.props : {}),
      ...parsed.data.props,
    });
    if (!checked.ok) {
      return NextResponse.json({ error: checked.error, issues: checked.issues }, { status: 400 });
    }
    update.props = checked.props;
  }

  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
  }

  const { data: updated, error } = await db
    .from("project_sections")
    .update(update)
    .eq("id", sectionId)
    .select("id, page_id, section_type, sort_order, props, updated_at")
    .single();

  if (error || !updated) {
    return NextResponse.json({ error: "Could not save section.", detail: sanitizeApiError(error?.message) }, { status: 500 });
  }

  await db.from("projects").update({ updated_at: new Date().toISOString() }).eq("id", projectId);

  if (sectionRow.section_type === "navigation" || sectionRow.section_type === "footer") {
    const { data: proj } = await db.from("projects").select("site_chrome").eq("id", projectId).maybeSingle();
    let chrome = parseSiteChrome(proj?.site_chrome);
    if (update.props) {
      chrome = patchSiteChromePart(
        { ...chrome, enabled: true },
        sectionRow.section_type === "navigation" ? "header" : "footer",
        update.props as Record<string, unknown>,
      );
      await db.from("projects").update({ site_chrome: chrome }).eq("id", projectId);
    }
  }

  return NextResponse.json({ section: updated });
}

export async function DELETE(req: Request, { params }: Params) {
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;

  if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  const gate = await requireProjectDb(supabase, user, projectId, "sections.delete");
  if (!gate) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  const blocked = rejectLegacySectionWrite(gate.access.project);
  if (blocked) return blocked;
  const { db } = gate;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "sectionId required." }, { status: 400 });
  }

  const { data: sectionRow } = await db
    .from("project_sections")
    .select("id, page_id")
    .is("parent_id", null) // 3C: 3B readers see page-root sections only
    .eq("id", parsed.data.sectionId)
    .maybeSingle();
  if (!sectionRow) return NextResponse.json({ error: "Section not found." }, { status: 404 });

  const { data: pageRow } = await db
    .from("project_pages")
    .select("project_id")
    .eq("id", sectionRow.page_id)
    .maybeSingle();
  if (!pageRow || pageRow.project_id !== projectId) {
    return NextResponse.json({ error: "Section not found." }, { status: 404 });
  }

  const { error } = await db.from("project_sections").delete().eq("id", parsed.data.sectionId);
  if (error) {
    logCreate("sections.delete_failed", { userId: user.id, projectId, message: error.message });
    return NextResponse.json({ error: "Could not delete section." }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

