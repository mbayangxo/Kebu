import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { documentToRows, rowsToDocument } from "@/lib/create/kcd-adapter";
import { createKcdPublishedSnapshot, readKcdPublishedSnapshot } from "@/lib/create/kcd-published-snapshot";
import { builderOperationsEnabled, builderRenderPath } from "@/lib/create/kcd-render-flag";
import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { sanitizeApiError } from "@/lib/sanitize-error";
import { builderRateLimit } from "@/lib/api-guard";
import { requireUser, logCreate } from "@/lib/create/auth";
import {
  buildSnapshotFromDb,
  replaceWebsiteDefinition,
} from "@/lib/create/persist-site";
import { validateWebsiteDefinition } from "@/lib/create/website-schema";
import { recordProjectFlow } from "@/lib/platform/flow-events";
import { assertProjectEditorAccess, dbForProjectAccess } from "@/lib/create/project-access";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const restoreSchema = z.object({
  versionId: z.string().uuid(),
});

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

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = restoreSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "versionId required." }, { status: 400 });
  }

  const access = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId,
    select: "id, owner_id, document_schema_version",
    action: "version-restore",
  });

  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const db = dbForProjectAccess(supabase, access.via);
  const ownerId = String(access.project.owner_id);

  const { data: version, error: versionError } = await db
    .from("website_versions")
    .select("id, version_number, snapshot")
    .eq("id", parsed.data.versionId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (versionError || !version) {
    return NextResponse.json({ error: "Version not found." }, { status: 404 });
  }

  let newVersionNumber: number;
  if (access.project.document_schema_version === "kcd-1") {
    if (!builderOperationsEnabled(projectId) || builderRenderPath(projectId) !== "kcd") {
      return NextResponse.json({ error: "Operation editing is unavailable for this draft." }, { status: 503 });
    }
    const saved = readKcdPublishedSnapshot(version.snapshot)?.nativeDocument;
    if (!saved || saved.id !== projectId || saved.meta.documentSchemaVersion !== "kcd-1") {
      return NextResponse.json({ error: "This version is incompatible with the current draft." }, { status: 409 });
    }
    try {
      const admin = createAdminClient();
      const source = await admin.rpc("kcd_publish_source", { p_project_id: projectId, p_owner_id: ownerId });
      if (source.error || !source.data) throw new Error("Draft unavailable");
      // Checkpoint the editable source before any publish-only catalog enrichment.
      const current = rowsToDocument(source.data).document;
      const checkpoint = createKcdPublishedSnapshot(current).snapshot;
      const result = await admin.rpc("restore_kcd_draft", {
        p_project: projectId, p_owner: ownerId, p_actor: user.id, p_version: version.id,
        p_snapshot: version.snapshot, p_source: source.data, p_checkpoint: checkpoint,
        p_rows: documentToRows(saved),
      });
      if (result.error?.code === "40001") {
        return NextResponse.json({ error: "Draft changed during restore. Reload and review your changes." }, { status: 409 });
      }
      if (result.error || !Number.isSafeInteger(result.data)) throw new Error("Unconfirmed restore");
      newVersionNumber = result.data;
    } catch {
      return NextResponse.json({ error: "Could not confirm the restore. Reload and review your draft before retrying." }, { status: 503 });
    }
  } else {
    const validated = validateWebsiteDefinition(version.snapshot);
    if (!validated.ok) {
      return NextResponse.json(
        { error: "Saved version is no longer valid.", detail: validated.error },
        { status: 409 },
      );
    }

    const current = await buildSnapshotFromDb(db, projectId);
    if (!current) {
      return NextResponse.json({ error: "Could not checkpoint current draft." }, { status: 500 });
    }

    const { data: lastVersion } = await db
      .from("website_versions")
      .select("version_number")
      .eq("project_id", projectId)
      .order("version_number", { ascending: false })
      .limit(1)
      .maybeSingle();

    const checkpointNumber = (lastVersion?.version_number ?? 0) + 1;
    const { error: checkpointError } = await db.from("website_versions").insert({
      project_id: projectId,
      version_number: checkpointNumber,
      label: "Before restore",
      snapshot: current,
      created_by: user.id,
    });

    if (checkpointError) {
      return NextResponse.json(
        { error: "Could not checkpoint current draft before restore." },
        { status: 500 },
      );
    }

    const restored = await replaceWebsiteDefinition({
      supabase: db,
      user,
      projectId,
      definition: validated.data,
      versionLabel: `Restored version ${version.version_number}`,
      expectedOwnerId: ownerId,
    });

    if (!restored.ok) {
      return NextResponse.json(
        { error: restored.error, detail: sanitizeApiError(restored.detail) },
        { status: restored.status },
      );
    }

    newVersionNumber = restored.versionNumber;
  }

  logCreate("website.version_restored", {
    userId: user.id,
    projectId,
    sourceVersionNumber: version.version_number,
    newVersionNumber,
  });
  await recordProjectFlow({
    eventType: "website.version_restored",
    projectId,
    actorUserId: user.id,
    idempotencyKey: `website.version_restored:${projectId}:${newVersionNumber}`,
    payload: { sourceVersionNumber: version.version_number, newVersionNumber },
    notification: {
      title: "Draft restored",
      body: `Version ${version.version_number} was restored safely. Publish separately when ready.`,
      actionUrl: `/create/${projectId}`,
    },
  });

  return NextResponse.json({
    ok: true,
    restoredVersionNumber: version.version_number,
    newVersionNumber,
    message: "Draft restored. Publish separately to update the live site.",
  });
}
