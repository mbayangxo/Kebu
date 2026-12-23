import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { BRAND_KIT_ADMIN_ROLES, roleCanManageBrandKitEditors } from "@/lib/studio/brand-kit-permissions";
import { createServiceClient } from "@/lib/opportunity/admin";

export const dynamic = "force-dynamic";

type MemberIdentity = { userId: string; name: string | null; email: string | null };

/**
 * `user_profiles` is strictly own-row RLS (a teammate cannot read another
 * teammate's name/email through the caller's own client — see
 * app/components/business/business-team-panel.tsx, which shows no identity
 * for existing members for the exact same reason). Resolving who a grant is
 * actually for needs a service-role lookup, scoped tightly to the member
 * rows of *this one business* that the caller has already been confirmed to
 * administer — never a general cross-business profile lookup.
 */
async function resolveIdentities(userIds: string[]): Promise<Map<string, MemberIdentity>> {
  const map = new Map<string, MemberIdentity>();
  if (!userIds.length) return map;
  const service = createServiceClient();
  if (!service) return map;
  const { data } = await service.from("user_profiles").select("id, name, email").in("id", userIds);
  for (const row of data ?? []) {
    map.set(row.id as string, { userId: row.id as string, name: (row.name as string | null) ?? null, email: (row.email as string | null) ?? null });
  }
  return map;
}

export async function GET() {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;

  const workspace = await loadActiveWorkspaceScope(supabase, user.id);
  if (!workspace.activeBusinessId) {
    return NextResponse.json({ error: "Switch to a Kebu business space to manage Brand Kit editors." }, { status: 409 });
  }
  if (!roleCanManageBrandKitEditors(workspace.role)) {
    return NextResponse.json({ error: "Only the business owner or an administrator can manage Brand Kit editors." }, { status: 403 });
  }

  const { data: members, error: membersError } = await supabase
    .from("business_members")
    .select("user_id, role")
    .eq("business_id", workspace.activeBusinessId)
    .eq("status", "active");
  if (membersError) {
    return NextResponse.json({ error: "Could not load the team." }, { status: 500 });
  }

  const { data: grants, error: grantsError } = await supabase
    .from("business_brand_kit_editors")
    .select("user_id, granted_by, granted_at")
    .eq("business_id", workspace.activeBusinessId);
  if (grantsError) {
    return NextResponse.json(
      { error: grantsError.message?.includes("does not exist") ? "Apply the Brand Kit permissions rollout." : "Could not load Brand Kit editor grants." },
      { status: 500 },
    );
  }

  const grantedUserIds = new Set((grants ?? []).map((g) => g.user_id as string));
  const allIds = Array.from(new Set([...(members ?? []).map((m) => m.user_id as string), ...grantedUserIds]));
  const identities = await resolveIdentities(allIds);

  const roleGranted = (members ?? [])
    .filter((m) => (BRAND_KIT_ADMIN_ROLES as readonly string[]).includes(m.role as string))
    .map((m) => ({ ...identities.get(m.user_id as string), userId: m.user_id, role: m.role }));

  const explicitGrants = (grants ?? []).map((g) => ({
    ...identities.get(g.user_id as string),
    userId: g.user_id,
    grantedBy: g.granted_by,
    grantedAt: g.granted_at,
  }));

  const eligibleMembers = (members ?? [])
    .filter((m) => !(BRAND_KIT_ADMIN_ROLES as readonly string[]).includes(m.role as string) && !grantedUserIds.has(m.user_id as string))
    .map((m) => ({ ...identities.get(m.user_id as string), userId: m.user_id, role: m.role }));

  return NextResponse.json({ roleGranted, explicitGrants, eligibleMembers });
}

const grantSchema = z.object({ userId: z.string().uuid() });

export async function POST(req: Request) {
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;
  const limited = builderRateLimit(req);
  if (limited) return limited;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const parsed = grantSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "A team member id is required." }, { status: 400 });
  }

  const workspace = await loadActiveWorkspaceScope(supabase, user.id);
  if (!workspace.activeBusinessId) {
    return NextResponse.json({ error: "Switch to a Kebu business space to manage Brand Kit editors." }, { status: 409 });
  }
  if (!roleCanManageBrandKitEditors(workspace.role)) {
    return NextResponse.json({ error: "Only the business owner or an administrator can grant Brand Kit edit access." }, { status: 403 });
  }

  // RLS also requires the target to be an active member of this same
  // business — this check exists only to return a clear message instead of
  // a generic failed write.
  const { data: targetMembership } = await supabase
    .from("business_members")
    .select("user_id")
    .eq("business_id", workspace.activeBusinessId)
    .eq("user_id", parsed.data.userId)
    .eq("status", "active")
    .maybeSingle();
  if (!targetMembership) {
    return NextResponse.json({ error: "That person is not an active member of this business." }, { status: 404 });
  }

  const { error } = await supabase.from("business_brand_kit_editors").upsert(
    { business_id: workspace.activeBusinessId, user_id: parsed.data.userId, granted_by: user.id },
    { onConflict: "business_id,user_id" },
  );
  if (error) {
    return NextResponse.json(
      { error: error.message?.includes("does not exist") ? "Apply the Brand Kit permissions rollout." : "Could not grant Brand Kit edit access." },
      { status: 500 },
    );
  }

  return NextResponse.json({ granted: true, userId: parsed.data.userId });
}

export async function DELETE(req: Request) {
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;

  const url = new URL(req.url);
  const parsed = grantSchema.safeParse({ userId: url.searchParams.get("userId") });
  if (!parsed.success) {
    return NextResponse.json({ error: "A team member id is required." }, { status: 400 });
  }

  const workspace = await loadActiveWorkspaceScope(supabase, user.id);
  if (!workspace.activeBusinessId) {
    return NextResponse.json({ error: "Switch to a Kebu business space to manage Brand Kit editors." }, { status: 409 });
  }
  if (!roleCanManageBrandKitEditors(workspace.role)) {
    return NextResponse.json({ error: "Only the business owner or an administrator can revoke Brand Kit edit access." }, { status: 403 });
  }

  const { data: deleted, error } = await supabase
    .from("business_brand_kit_editors")
    .delete()
    .eq("business_id", workspace.activeBusinessId)
    .eq("user_id", parsed.data.userId)
    .select("user_id")
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: "Could not revoke Brand Kit edit access." }, { status: 500 });
  }
  if (!deleted) {
    return NextResponse.json({ error: "That grant was not found." }, { status: 404 });
  }

  return NextResponse.json({ revoked: true, userId: parsed.data.userId });
}
