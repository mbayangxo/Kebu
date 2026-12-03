import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser } from "@/lib/create/auth";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  action: z.literal("cancel"),
});

/** Cancel a scheduled post before it is due — never after (once 'due' a worker may already be sending it). */
export async function PATCH(req: Request, { params }: Params) {
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id } = await params;
  const workspace = await loadActiveWorkspaceScope(supabase, user.id);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  let query = supabase.from("scheduled_posts").update({ status: "cancelled" }).eq("id", id).eq("status", "scheduled");
  query = workspace.activeBusinessId ? query.eq("business_id", workspace.activeBusinessId) : query.is("business_id", null);
  const { data, error } = await query.select("id, status").maybeSingle();

  if (error) return NextResponse.json({ error: sanitizeApiError(error.message) }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Not found, or it is already due/sent and can no longer be cancelled." }, { status: 409 });

  return NextResponse.json({ post: { id: data.id, status: data.status } });
}

export async function DELETE(req: Request, { params }: Params) {
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id } = await params;
  const workspace = await loadActiveWorkspaceScope(supabase, user.id);

  let query = supabase.from("scheduled_posts").delete().eq("id", id).in("status", ["scheduled", "cancelled", "failed"]);
  query = workspace.activeBusinessId ? query.eq("business_id", workspace.activeBusinessId) : query.is("business_id", null);
  const { data, error } = await query.select("id").maybeSingle();

  if (error) return NextResponse.json({ error: sanitizeApiError(error.message) }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Not found, or it is currently being sent and cannot be removed." }, { status: 409 });

  return NextResponse.json({ ok: true });
}
