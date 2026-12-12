import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { NextResponse } from "next/server";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { assertShopProjectAccess } from "@/lib/shop/shop-project-access";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; flowId: string }> };

const patchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  status: z.enum(["draft", "active", "paused"]).optional(),
  from_email: z.string().trim().email().max(254).optional(),
  from_name: z.string().trim().max(120).optional(),
  reply_to: z.string().trim().email().max(254).optional().nullable(),
});

async function resolveFlowAccess(
  supabase: SupabaseClient,
  userId: string,
  email: string | null | undefined,
  projectId: string,
  flowId: string,
  action: string,
) {
  const access = await assertShopProjectAccess(supabase, { userId, email, projectId, action });
  if (!access?.project.business_id) return null;
  const db = access.db;

  const { data: flow } = await db
    .from("email_flows")
    .select("id, business_id, name, trigger_type, status, from_email, from_name, reply_to")
    .eq("id", flowId)
    .eq("business_id", access.project.business_id)
    .maybeSingle();

  if (!flow) return null;
  return { flow, db };
}

/** Get a single flow with its steps. */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId, flowId } = await params;

  const resolved = await resolveFlowAccess(supabase, user.id, user.email, projectId, flowId, "flow-get");
  if (!resolved) return NextResponse.json({ error: "Flow not found." }, { status: 404 });
  const { flow, db } = resolved;

  const { data: steps } = await db
    .from("email_flow_steps")
    .select("id, flow_id, sort_order, delay_hours, subject, body_html, body_text, created_at, updated_at")
    .eq("flow_id", flowId)
    .order("sort_order", { ascending: true });

  return NextResponse.json({ flow, steps: steps ?? [] });
}

/** Update flow name / status / sender. */
export async function PATCH(req: Request, { params }: Params) {
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId, flowId } = await params;

  let body: unknown;
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input.", issues: parsed.error.flatten() }, { status: 400 });
  }

  const resolved = await resolveFlowAccess(supabase, user.id, user.email, projectId, flowId, "flow-patch");
  if (!resolved) return NextResponse.json({ error: "Flow not found." }, { status: 404 });
  const { db } = resolved;

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (parsed.data.name !== undefined) updates.name = parsed.data.name;
  if (parsed.data.status !== undefined) updates.status = parsed.data.status;
  if (parsed.data.from_email !== undefined) updates.from_email = parsed.data.from_email;
  if (parsed.data.from_name !== undefined) updates.from_name = parsed.data.from_name;
  if ("reply_to" in parsed.data) updates.reply_to = parsed.data.reply_to ?? null;

  const { data, error } = await db
    .from("email_flows")
    .update(updates)
    .eq("id", flowId)
    .select("id, name, trigger_type, status, from_email, from_name, reply_to, updated_at")
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "Could not update flow.", detail: sanitizeApiError(error?.message) }, { status: 500 });
  }

  return NextResponse.json({ flow: data });
}

/** Delete a flow (cascades steps + enrollments). */
export async function DELETE(_req: Request, { params }: Params) {
  const originBlocked = assertSameOriginMutation(_req);
  if (originBlocked) return originBlocked;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId, flowId } = await params;

  const resolved = await resolveFlowAccess(supabase, user.id, user.email, projectId, flowId, "flow-delete");
  if (!resolved) return NextResponse.json({ error: "Flow not found." }, { status: 404 });
  const { db } = resolved;

  const { error } = await db.from("email_flows").delete().eq("id", flowId);
  if (error) {
    return NextResponse.json({ error: "Could not delete flow.", detail: sanitizeApiError(error.message) }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
