import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Who may write to a shared (business-scoped) Brand Kit, beyond its own
 * creator: the business owner and authorized administrators (same tier the
 * rest of this codebase already uses for business-scoped Studio resources —
 * see `bm.role in ('founder', 'administrator')` in
 * supabase/migrations/20260920093000_studio_video_workspace_rls.sql and
 * siblings), plus a dedicated `brand_manager` role
 * (lib/business/team-roles.ts). Everyone else may read/use an approved kit
 * but not modify the master — any further write access is an explicit,
 * per-member grant (`business_brand_kit_editors`), not a role.
 *
 * This mirrors the real database RLS in
 * supabase/rollouts/business-brand-kit-permissions.sql exactly — it exists
 * so the API layer can return a clean 403 *before* a write reaches the
 * database, not as the actual security boundary. RLS is the boundary: a
 * write that bypasses this check (a raw PostgREST call, a bug here) is
 * still rejected server-side. See tests/studio/brand-kit-permissions.db.test.ts
 * for the real-Postgres proof of that claim.
 */
export const BRAND_KIT_ADMIN_ROLES = ["founder", "administrator", "brand_manager"] as const;

/** True if this business-member role alone grants Brand Kit write access. */
export function roleCanEditBrandKit(role: string | null | undefined): boolean {
  return role != null && (BRAND_KIT_ADMIN_ROLES as readonly string[]).includes(role);
}

/** Only the owner/administrator tier may grant or revoke another member's explicit edit access — never a brand_manager delegating further, to keep the grant chain short and auditable. */
export function roleCanManageBrandKitEditors(role: string | null | undefined): boolean {
  return role === "founder" || role === "administrator";
}

export type BrandKitPermissionInput = {
  userId: string;
  /** The kit's own business_id (null = a personal kit). */
  businessId: string | null;
  /** The kit's own owner_id (the user who created it), when known. */
  ownerId?: string | null;
  /** The caller's role in the kit's business, from the active workspace scope. Ignored for a personal kit. */
  callerRole: string | null;
};

/**
 * Whether `userId` may create/update/delete this kit. A personal kit
 * (businessId null) is owner-only. A business-scoped kit is editable by its
 * own creator, by an owner/administrator/brand_manager member, or by anyone
 * holding an explicit `business_brand_kit_editors` grant for that business —
 * checked with one extra query only when the cheaper role check doesn't
 * already settle it.
 */
export async function canEditBusinessBrandKit(
  supabase: SupabaseClient,
  input: BrandKitPermissionInput,
): Promise<boolean> {
  if (!input.businessId) {
    return input.ownerId == null || input.ownerId === input.userId;
  }
  if (input.ownerId && input.ownerId === input.userId) return true;
  if (roleCanEditBrandKit(input.callerRole)) return true;

  const { data } = await supabase
    .from("business_brand_kit_editors")
    .select("user_id")
    .eq("business_id", input.businessId)
    .eq("user_id", input.userId)
    .maybeSingle();
  return Boolean(data);
}

/** Whether a *new* kit may be created in this business. Deliberately does not take an ownerId shortcut — the inserting user always equals the would-be owner_id, so that branch would make this a no-op gate. */
export async function canCreateBusinessBrandKit(
  supabase: SupabaseClient,
  opts: { userId: string; businessId: string | null; callerRole: string | null },
): Promise<boolean> {
  if (!opts.businessId) return true;
  if (roleCanEditBrandKit(opts.callerRole)) return true;
  const { data } = await supabase
    .from("business_brand_kit_editors")
    .select("user_id")
    .eq("business_id", opts.businessId)
    .eq("user_id", opts.userId)
    .maybeSingle();
  return Boolean(data);
}
