import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceClient } from "@/lib/opportunity/admin";
import { logSupportAccess, resolveSupportAuthorization } from "@/lib/create/support-access";
import { currentSupportSession } from "@/lib/create/support-session";

export type ProjectAccessRow = {
  id: string;
  owner_id: string;
  title?: string | null;
  subdomain?: string | null;
  business_id?: string | null;
  [key: string]: unknown;
};

export type ProjectAccessVia = "owner" | "support" | "team" | "member";

/** Seats a direct project collaborator (public.project_members) may hold. */
export type ProjectMemberRole = "admin" | "editor" | "viewer";

export const PROJECT_MEMBER_ROLES: readonly ProjectMemberRole[] = [
  "admin",
  "editor",
  "viewer",
] as const;

const PROJECT_MEMBER_ROLE_RANK: Record<ProjectMemberRole, number> = {
  viewer: 1,
  editor: 2,
  admin: 3,
};

export function isProjectMemberRole(value: unknown): value is ProjectMemberRole {
  return value === "admin" || value === "editor" || value === "viewer";
}

function projectMemberRoleMeets(role: ProjectMemberRole, minimum: ProjectMemberRole): boolean {
  return PROJECT_MEMBER_ROLE_RANK[role] >= PROJECT_MEMBER_ROLE_RANK[minimum];
}

export class ProjectAccessQueryError extends Error {
  constructor(stage: "owner" | "project" | "membership", message: string) {
    super(`Project access ${stage} lookup failed: ${message}`);
    this.name = "ProjectAccessQueryError";
  }
}

/** Roles that may operate a linked shop (not viewers / finance-only). */
export const SHOP_TEAM_ROLES = [
  "founder",
  "cofounder",
  "administrator",
  "store_manager",
  "manager",
  "creative",
] as const;

/**
 * Owner always wins. A direct project_members seat (added via the Collaborators panel /
 * lib/create/project-members.ts) grants access at its role, gated at `minimumRole`
 * (default "editor" — a plain "viewer" seat may read a project but not operate as its
 * de facto editor unless the caller explicitly lowers the bar, e.g. the read-only GET route).
 * Active business members with shop roles may also access via service role (RLS alone is
 * owner/project_members-scoped, not business-scoped). Support admins (env allowlist) may
 * load/edit the same way.
 */
export async function assertProjectEditorAccess(
  userClient: SupabaseClient,
  opts: {
    userId: string;
    email?: string | null;
    projectId: string;
    select?: string;
    action?: string;
    /** Minimum project_members seat that qualifies as access. Defaults to "editor". */
    minimumRole?: ProjectMemberRole;
  },
): Promise<
  | { project: ProjectAccessRow; via: ProjectAccessVia; role?: ProjectMemberRole }
  | null
> {
  const select = opts.select ?? "id, owner_id, title, subdomain, business_id";
  const minimumRole = opts.minimumRole ?? "editor";
  const { data: owned, error: ownerError } = await userClient
    .from("projects")
    .select(select)
    .eq("id", opts.projectId)
    .eq("owner_id", opts.userId)
    .maybeSingle();

  if (ownerError) {
    throw new ProjectAccessQueryError("owner", ownerError.message);
  }

  if (owned) {
    return { project: owned as unknown as ProjectAccessRow, via: "owner" };
  }

  const service = createServiceClient();
  if (!service) {
    return null;
  }

  const { data: project, error: projectError } = await service
    .from("projects")
    .select(select)
    .eq("id", opts.projectId)
    .maybeSingle();

  if (projectError) {
    throw new ProjectAccessQueryError("project", projectError.message);
  }

  if (!project) return null;

  const row = project as unknown as ProjectAccessRow;

  // Direct project collaborator (public.project_members) — the gap this function used to have:
  // the owner-only fast path above, and everything below it, never looked at this table at all.
  const { data: member, error: memberError } = await service
    .from("project_members")
    .select("role")
    .eq("project_id", opts.projectId)
    .eq("user_id", opts.userId)
    .maybeSingle();

  if (memberError) {
    throw new ProjectAccessQueryError("membership", memberError.message);
  }

  if (
    member &&
    isProjectMemberRole(member.role) &&
    projectMemberRoleMeets(member.role, minimumRole)
  ) {
    return { project: row, via: "member", role: member.role };
  }

  const businessId =
    typeof row.business_id === "string" && row.business_id ? row.business_id : null;

  if (businessId) {
    const { data: member, error: membershipError } = await service
      .from("business_members")
      .select("role")
      .eq("business_id", businessId)
      .eq("user_id", opts.userId)
      .eq("status", "active")
      .maybeSingle();

    if (membershipError) {
      throw new ProjectAccessQueryError("membership", membershipError.message);
    }

    if (
      member &&
      (SHOP_TEAM_ROLES as readonly string[]).includes(String(member.role))
    ) {
      return { project: row, via: "team" };
    }
  }

  const supportAuthorization = await resolveSupportAuthorization(service, {
    id: opts.userId,
    email: opts.email,
  });
  if (!supportAuthorization) return null;

  const supportSession = await currentSupportSession({
    userId: opts.userId,
    projectId: opts.projectId,
  });
  if (!supportSession) return null;

  logSupportAccess({
    supportUserId: opts.userId,
    supportEmail: opts.email,
    projectId: opts.projectId,
    ownerId: row.owner_id,
    action: opts.action ?? "open",
    reason: supportSession.reason,
  });

  return { project: row, via: "support" };
}

/** Client to use for subsequent reads/writes (service role when support/team). */
export function dbForProjectAccess(
  userClient: SupabaseClient,
  via: ProjectAccessVia,
): SupabaseClient {
  if (via === "owner") return userClient;
  const service = createServiceClient();
  return service ?? userClient;
}
