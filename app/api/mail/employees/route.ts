import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { loadActiveBusinessMailContext } from "@/lib/mail/business-mail";
import { normalizeMailboxLocalPart } from "@/lib/mail/address";

export const dynamic = "force-dynamic";

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"),
    userId: z.string().uuid(),
    mailDomainId: z.string().uuid(),
    localPart: z.string().trim().min(1).max(48),
    displayName: z.string().trim().min(1).max(120),
  }),
  z.object({
    action: z.literal("set_active"),
    mailboxId: z.string().uuid(),
    isActive: z.boolean(),
  }),
]);

/**
 * Employee mailboxes (amina@companyname.<verified-domain>) — one address
 * scoped to exactly one named employee, distinct from a department-style
 * shared mailbox (app/api/mail/shared/route.ts, many people, one address)
 * and from the all-active-member-visible 'business' type (hello@, orders@).
 * This management API is admin-only (mirrors app/api/mail/shared/route.ts
 * and app/api/mail/business/route.ts's own canManage gate) — an employee's
 * own assigned mailbox simply appears in their normal GET /api/mail/mailboxes
 * list once created, enforced by RLS (can_access_mailbox), not by this route.
 */
export async function GET() {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;

  const context = await loadActiveBusinessMailContext(supabase, user.id);
  if (context.mode !== "business" || !context.businessId) {
    return NextResponse.json({ error: "Switch to a Business Kebu to manage employee mailboxes." }, { status: 409 });
  }
  if (!context.canManage) {
    return NextResponse.json({ error: "Your business role cannot manage employee mailboxes." }, { status: 403 });
  }

  const { data: mailboxes, error: mailboxError } = await supabase
    .from("mailboxes")
    .select("id, address, display_name, is_active, owner_user_id, created_at")
    .eq("business_id", context.businessId)
    .eq("mailbox_type", "employee")
    .order("created_at", { ascending: true });

  if (mailboxError) {
    return NextResponse.json({ error: "Could not load employee mailboxes." }, { status: 500 });
  }

  const ownerIds = (mailboxes ?? []).map((mailbox) => mailbox.owner_user_id).filter((id): id is string => Boolean(id));
  const { data: ownerProfiles } = ownerIds.length
    ? await supabase.from("user_profiles").select("id, name, email").in("id", ownerIds)
    : { data: [] };
  const profileById = new Map((ownerProfiles ?? []).map((profile) => [profile.id, profile]));

  const results = (mailboxes ?? []).map((mailbox) => ({
    id: mailbox.id,
    address: mailbox.address,
    displayName: mailbox.display_name,
    isActive: mailbox.is_active,
    createdAt: mailbox.created_at,
    ownerUserId: mailbox.owner_user_id,
    ownerName: mailbox.owner_user_id ? profileById.get(mailbox.owner_user_id)?.name ?? null : null,
    ownerEmail: mailbox.owner_user_id ? profileById.get(mailbox.owner_user_id)?.email ?? null : null,
  }));

  const { data: activeMembers } = await supabase
    .from("business_members")
    .select("user_id, role")
    .eq("business_id", context.businessId)
    .eq("status", "active");

  const ownedUserIds = new Set((mailboxes ?? []).filter((mailbox) => mailbox.is_active).map((mailbox) => mailbox.owner_user_id));
  const candidateMembers = (activeMembers ?? []).filter((member) => !ownedUserIds.has(member.user_id));
  const candidateIds = candidateMembers.map((member) => member.user_id);
  const { data: candidateProfiles } = candidateIds.length
    ? await supabase.from("user_profiles").select("id, name, email").in("id", candidateIds)
    : { data: [] };
  const candidateProfileById = new Map((candidateProfiles ?? []).map((profile) => [profile.id, profile]));

  const candidates = candidateMembers.map((member) => ({
    userId: member.user_id,
    role: member.role as string,
    name: candidateProfileById.get(member.user_id)?.name ?? null,
    email: candidateProfileById.get(member.user_id)?.email ?? null,
  }));

  return NextResponse.json({ businessId: context.businessId, canManage: context.canManage, mailboxes: results, candidates });
}

export async function POST(req: Request) {
  const limited = builderRateLimit(req);
  if (limited) return limited;
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;

  const context = await loadActiveBusinessMailContext(supabase, user.id);
  if (context.mode !== "business" || !context.businessId) {
    return NextResponse.json({ error: "Switch to a Business Kebu first." }, { status: 409 });
  }
  if (!context.canManage) {
    return NextResponse.json({ error: "Your business role cannot manage employee mailboxes." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid employee mailbox request.", issues: parsed.error.flatten() }, { status: 400 });
  }

  if (parsed.data.action === "set_active") {
    const { data: mailbox } = await supabase
      .from("mailboxes")
      .select("id, address, is_active")
      .eq("id", parsed.data.mailboxId)
      .eq("business_id", context.businessId)
      .eq("mailbox_type", "employee")
      .maybeSingle();
    if (!mailbox) {
      return NextResponse.json({ error: "Employee mailbox not found in this Business Kebu." }, { status: 404 });
    }

    const { data: updated, error } = await supabase
      .from("mailboxes")
      .update({ is_active: parsed.data.isActive, updated_at: new Date().toISOString() })
      .eq("id", mailbox.id)
      .select("*")
      .single();
    if (error || !updated) {
      return NextResponse.json({ error: "Could not update that employee mailbox." }, { status: 500 });
    }

    await supabase.from("mail_audit_events").insert({
      mailbox_id: mailbox.id,
      business_id: context.businessId,
      actor_user_id: user.id,
      event_type: parsed.data.isActive ? "employee_mail.mailbox_reactivated" : "employee_mail.mailbox_deactivated",
      metadata: { address: mailbox.address },
    });

    return NextResponse.json({ mailbox: updated });
  }

  // action === "create"
  const { data: targetMember } = await supabase
    .from("business_members")
    .select("user_id, role")
    .eq("business_id", context.businessId)
    .eq("user_id", parsed.data.userId)
    .eq("status", "active")
    .maybeSingle();
  if (!targetMember) {
    return NextResponse.json({ error: "That person isn't an active member of this Business Kebu." }, { status: 409 });
  }

  const { data: mailDomain } = await supabase
    .from("mail_domains")
    .select("id, domain, status")
    .eq("id", parsed.data.mailDomainId)
    .eq("business_id", context.businessId)
    .eq("status", "verified")
    .maybeSingle();
  if (!mailDomain) {
    return NextResponse.json({ error: "Verify the business mail domain before assigning an employee address." }, { status: 409 });
  }

  const localPart = normalizeMailboxLocalPart(parsed.data.localPart);
  const address = localPart + "@" + mailDomain.domain;

  const { data: mailbox, error } = await supabase
    .from("mailboxes")
    .insert({
      owner_user_id: parsed.data.userId,
      business_id: context.businessId,
      mailbox_type: "employee",
      address,
      display_name: parsed.data.displayName,
      mail_domain_id: mailDomain.id,
      local_part: localPart,
      is_active: true,
    })
    .select("*")
    .single();

  if (error?.code === "23505") {
    return NextResponse.json({ error: "That person already has an active employee mailbox, or that address is already taken." }, { status: 409 });
  }
  if (error || !mailbox) {
    return NextResponse.json({ error: "Could not create employee mailbox." }, { status: 500 });
  }

  await supabase.from("mail_audit_events").insert({
    mailbox_id: mailbox.id,
    business_id: context.businessId,
    actor_user_id: user.id,
    event_type: "employee_mail.mailbox_created",
    metadata: { address, employeeUserId: parsed.data.userId },
  });

  return NextResponse.json({ mailbox }, { status: 201 });
}
