import type { SupabaseClient } from "@supabase/supabase-js";

export const BUSINESS_MAIL_ADMIN_ROLES = new Set([
  "founder",
  "cofounder",
  "director",
  "administrator",
  "manager",
]);

export function canManageBusinessMailRole(role: string | null | undefined) {
  return Boolean(role && BUSINESS_MAIL_ADMIN_ROLES.has(role));
}

export async function loadActiveBusinessMailContext(
  supabase: SupabaseClient,
  userId: string,
) {
  const { data: profile } = await supabase
    .from("user_profiles")
    .select("active_business_id")
    .eq("id", userId)
    .maybeSingle();

  const businessId = profile?.active_business_id ?? null;
  if (!businessId) {
    return {
      mode: "personal" as const,
      businessId: null,
      businessName: null,
      role: null,
      canManage: false,
    };
  }

  const { data: membership } = await supabase
    .from("business_members")
    .select("business_id, role")
    .eq("business_id", businessId)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();

  if (!membership) {
    return {
      mode: "personal" as const,
      businessId: null,
      businessName: null,
      role: null,
      canManage: false,
    };
  }

  const { data: business } = await supabase
    .from("businesses")
    .select("id, legal_name, trading_name")
    .eq("id", businessId)
    .maybeSingle();

  return {
    mode: "business" as const,
    businessId,
    businessName: business?.trading_name?.trim() || business?.legal_name || "Business Kebu",
    role: membership.role as string,
    canManage: canManageBusinessMailRole(membership.role),
  };
}

/**
 * JS mirror of public.can_send_mailbox() — see that function's own
 * comments in supabase/migrations for the authoritative, RLS-enforced
 * version. This mirror exists only so app/api/mail/send/route.ts (and
 * others) can produce an honest, diagnosable error message before ever
 * touching the database; RLS is what actually enforces it.
 *
 * Fixed here, not just extended: before this, the 'shared' branch below
 * never existed at all — every non-personal mailbox fell through to the
 * generic "must hold a business-mail-admin role" check at the bottom,
 * which is correct for 'business' mailboxes but defeats a 'shared'
 * mailbox's entire point (ordinary teammates, not just admins, sharing one
 * address with no shared password). can_send_mailbox() in Postgres has
 * allowed a plain mail_shared_access member to send since
 * 20261027030000_kebu_mail_shared_access.sql shipped; this JS mirror was
 * never updated to match, so every such member's send request has always
 * been rejected by this function with a 403 before RLS was ever consulted.
 * Confirmed by direct code reading: app/api/mail/shared/route.ts and its
 * migration were the only files that commit touched; this file was not.
 */
export async function assertMailboxSendAccess(
  supabase: SupabaseClient,
  userId: string,
  mailboxId: string,
) {
  const { data: mailbox } = await supabase
    .from("mailboxes")
    .select("id, owner_user_id, business_id, mailbox_type, address, display_name, is_active, mail_domain_id")
    .eq("id", mailboxId)
    .eq("is_active", true)
    .maybeSingle();

  if (!mailbox) return null;

  if (mailbox.mailbox_type === "personal") {
    return mailbox.owner_user_id === userId && mailbox.business_id === null ? mailbox : null;
  }

  if (!mailbox.business_id) return null;

  const { data: membership } = await supabase
    .from("business_members")
    .select("role")
    .eq("business_id", mailbox.business_id)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();

  if (canManageBusinessMailRole(membership?.role)) return mailbox;

  if (mailbox.mailbox_type === "employee") {
    // Owner keeps send access only while still an active member of the
    // owning business — an offboarded employee's former address stops
    // working for them the next request, same freshness rule as 'business'.
    return membership && mailbox.owner_user_id === userId ? mailbox : null;
  }

  if (mailbox.mailbox_type === "shared") {
    const { data: access } = await supabase
      .from("mail_shared_access")
      .select("user_id")
      .eq("mailbox_id", mailbox.id)
      .eq("user_id", userId)
      .maybeSingle();
    return access ? mailbox : null;
  }

  // 'business' mailboxes (hello@, orders@): admin-tier role only, already
  // checked above — no other branch grants send access to them.
  return null;
}
