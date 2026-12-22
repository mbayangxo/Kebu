import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { NextResponse } from "next/server";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { assertShopProjectAccess } from "@/lib/shop/shop-project-access";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; flowId: string; stepId: string }> };

const patchSchema = z.object({
  sort_order: z.number().int().min(0).optional(),
  delay_hours: z.number().int().min(0).max(8760).optional(),
  subject: z.string().trim().max(200).optional(),
  body_html: z.string().trim().max(50000).optional(),
  body_text: z.string().trim().max(20000).optional(),
});

async function resolveStepAccess(
  supabase: SupabaseClient,
  userId: string,
  email: string | null | undefined,
  projectId: string,
  flowId: string,
  stepId: string,
  action: string,
) {
  const access = await assertShopProjectAccess(supabase, { userId, email, projectId, action });
  if (!access?.project.business_id) return null;
  const db = access.db;

  const { data: flow } = await db
    .from("email_flows")
    .select("id")
    .eq("id", flowId)
    .eq("business_id", access.project.business_id)
    .maybeSingle();

  if (!flow) return null;

  const { data: step } = await db
    .from("email_flow_steps")
    .select("id, flow_id, sort_order, delay_hours, subject, body_html, body_text")
    .eq("id", stepId)
    .eq("flow_id", flowId)
    .maybeSingle();

  if (!step) return null;
  return { step, db };
}

/** Update a step. */
export async function PATCH(req: Request, { params }: Params) {
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId, flowId, stepId } = await params;

  let body: unknown;
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input.", issues: parsed.error.flatten() }, { status: 400 });
  }

  const resolved = await resolveStepAccess(supabase, user.id, user.email, projectId, flowId, stepId, "flow-step-patch");
  if (!resolved) return NextResponse.json({ error: "Step not found." }, { status: 404 });
  const { db } = resolved;

  const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (parsed.data.sort_order !== undefined) updates.sort_order = parsed.data.sort_order;
  if (parsed.data.delay_hours !== undefined) updates.delay_hours = parsed.data.delay_hours;
  if (parsed.data.subject !== undefined) updates.subject = parsed.data.subject;
  if (parsed.data.body_html !== undefined) updates.body_html = parsed.data.body_html;
  if (parsed.data.body_text !== undefined) updates.body_text = parsed.data.body_text;

  const { data, error } = await db
    .from("email_flow_steps")
    .update(updates)
    .eq("id", stepId)
    .select("id, flow_id, sort_order, delay_hours, subject, body_html, body_text, updated_at")
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "Could not update step.", detail: sanitizeApiError(error?.message) }, { status: 500 });
  }

  return NextResponse.json({ step: data });
}

/** Delete a step. */
export async function DELETE(_req: Request, { params }: Params) {
  const originBlocked = assertSameOriginMutation(_req);
  if (originBlocked) return originBlocked;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId, flowId, stepId } = await params;

  const resolved = await resolveStepAccess(supabase, user.id, user.email, projectId, flowId, stepId, "flow-step-delete");
  if (!resolved) return NextResponse.json({ error: "Step not found." }, { status: 404 });
  const { db } = resolved;

  const { error } = await db.from("email_flow_steps").delete().eq("id", stepId);
  if (error) {
    return NextResponse.json({ error: "Could not delete step.", detail: sanitizeApiError(error.message) }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
