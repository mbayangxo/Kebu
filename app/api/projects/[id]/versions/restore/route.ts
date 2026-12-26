import { NextResponse } from "next/server";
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
    select: "id, owner_id",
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

  // KCD-native (operation-editing) published snapshots are a different, newer shape
  // (`{format:"kcd-1", document, rendererRequirement, contentHash, publishedAt}`) than the
  // legacy `WebsiteDefinition` this route otherwise restores. Running one through
  // `validateWebsiteDefinition` always fails schema validation — not because the version is
  // corrupt, but because this route has no restore path for that format yet. Telling the
  // owner "Saved version is no longer valid" in that case is false: the version is intact
  // and was saved correctly. Detect the format up front and say so honestly instead of
  // letting the legacy validator produce a misleading error. See
  // docs/KEBU_DEFERRED_ITEMS_LEDGER.md ("Version History: KCD-native restore") for the
  // real implementation this still needs.
  const snapshotFormat = (version.snapshot as Record<string, unknown> | null)?.format;
  if (snapshotFormat === "kcd-1") {
    return NextResponse.json(
      {
        error: "Restoring this version is not yet supported for operation-editing drafts.",
        detail:
          "This version was saved correctly and is intact. Kebu cannot yet restore an operation-editing (KCD) draft from version history — undo/redo and manual edits remain available, and this version is still safely stored.",
      },
      { status: 501 },
    );
  }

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

  logCreate("website.version_restored", {
    userId: user.id,
    projectId,
    sourceVersionNumber: version.version_number,
    newVersionNumber: restored.versionNumber,
  });
  await recordProjectFlow({
    eventType: "website.version_restored",
    projectId,
    actorUserId: user.id,
    idempotencyKey: `website.version_restored:${projectId}:${restored.versionNumber}`,
    payload: { sourceVersionNumber: version.version_number, newVersionNumber: restored.versionNumber },
    notification: {
      title: "Draft restored",
      body: `Version ${version.version_number} was restored safely. Publish separately when ready.`,
      actionUrl: `/create/${projectId}`,
    },
  });

  return NextResponse.json({
    ok: true,
    restoredVersionNumber: version.version_number,
    newVersionNumber: restored.versionNumber,
    message: "Draft restored. Publish separately to update the live site.",
  });
}
