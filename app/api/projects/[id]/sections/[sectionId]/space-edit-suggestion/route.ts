import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { rejectLegacySectionWrite } from "@/lib/create/kcd-write-guard";
import { assertProjectEditorAccess, dbForProjectAccess } from "@/lib/create/project-access";
import { parseImmersiveSpace } from "@/lib/create/immersive-space";
import { yandeConfigured } from "@/lib/yande/gateway";
import { suggestYandeCreativeEdit } from "@/lib/yande/creative-tools";
import "@/lib/yande/creative-tools-registry";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; sectionId: string }> };

const payload = z.object({
  instruction: z.string().trim().min(1).max(300),
});

const UUID_RE = /^[0-9a-f-]{36}$/i;

/**
 * Yandé's conversational-mutation slice for the Builder's native 3D immersive-space capability
 * — the first capability wired through the shared creative-tool interface
 * (lib/yande/creative-tools.ts, ledger D32 / queue #15) whose real state is a specific
 * project's own row, not something the client already holds and sends. Unlike
 * parallax-edit-suggestion/canvas-edit-suggestion/interaction-action-edit-suggestion, this
 * route:
 *
 * - reads the real current space SERVER-SIDE from `project_sections.props.space` (the client
 *   sends only the instruction — not the whole space, which can be large and which the client
 *   should not be trusted to echo back unmodified as "current state" for a server-side write);
 * - requires project access (`assertProjectEditorAccess`) to even perform that read, the same
 *   real check every other project-scoped Builder route uses — this is why that same check is
 *   ALSO declared as this capability's `authorize` hook on the shared interface itself (see
 *   lib/yande/immersive-space-edit.ts): a future capability built on this interface by someone
 *   who forgets their own route-level check still cannot bypass authorization through
 *   `suggestYandeCreativeEdit`, because the interface enforces it independently;
 * - on success, PERSISTS the merged, re-validated space back to the real row itself (real
 *   native creation/modification + persistence, the dimensions the D32 audit found 3D had zero
 *   access on) — not just a patch for the client to apply through some other save call.
 */
export async function POST(req: Request, { params }: Params) {
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId, sectionId } = await params;

  if (!projectId || !UUID_RE.test(projectId) || !sectionId || !UUID_RE.test(sectionId)) {
    return NextResponse.json({ error: "Invalid project or section id." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsedBody = payload.safeParse(body);
  if (!parsedBody.success) {
    return NextResponse.json({ error: "Invalid input.", issues: parsedBody.error.flatten() }, { status: 400 });
  }

  // Own route-level project access check — see the module doc above on why the shared
  // interface's `authorize` hook ALSO re-checks this independently rather than trusting this
  // route never to be bypassed or copy-pasted into a route that forgets it.
  const access = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId,
    action: "immersive_space_edit_suggestion",
    select: "id, owner_id, title, subdomain, business_id, document_schema_version",
  });
  if (!access) return NextResponse.json({ error: "Project not found — or you do not have access." }, { status: 404 });
  const blocked = rejectLegacySectionWrite(access.project);
  if (blocked) return blocked;
  const db = dbForProjectAccess(supabase, access.via);

  const { data: sectionRow } = await db
    .from("project_sections")
    .select("id, page_id, section_type, props")
    .eq("id", sectionId)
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

  const props = (typeof sectionRow.props === "object" && sectionRow.props ? sectionRow.props : {}) as Record<string, unknown>;
  if (props.layout !== "space" || !props.space) {
    return NextResponse.json({ error: "This section does not have a 3D space to edit." }, { status: 400 });
  }
  const currentSpace = parseImmersiveSpace(props.space);
  if (!currentSpace.ok) {
    return NextResponse.json({ error: "This section's saved 3D space is not currently valid." }, { status: 409 });
  }

  // Checked only once real project access, input and section state are all confirmed valid —
  // never signal whether Yandé's AI provider is configured to a caller who isn't authorized
  // to reach this project/section in the first place.
  if (!yandeConfigured()) {
    return NextResponse.json({ error: "Yande is not connected to an AI provider in this environment." }, { status: 503 });
  }

  try {
    const result = await suggestYandeCreativeEdit({
      capability: "immersive_space",
      userId: user.id,
      state: currentSpace.space,
      instruction: parsedBody.data.instruction,
      resourceId: projectId,
      supabase,
    });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 422 });

    const { data: updated, error } = await db
      .from("project_sections")
      .update({ props: { ...props, space: result.state } })
      .eq("id", sectionId)
      .select("id, props, updated_at")
      .single();
    if (error || !updated) {
      return NextResponse.json({ error: "Could not save the updated 3D space." }, { status: 500 });
    }

    await db.from("projects").update({ updated_at: new Date().toISOString() }).eq("id", projectId);

    return NextResponse.json({ space: result.state, updatedAt: updated.updated_at });
  } catch {
    return NextResponse.json({ error: "Yande couldn't suggest that 3D space change right now. Try again in a moment." }, { status: 502 });
  }
}
