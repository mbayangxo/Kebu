import type { SupabaseClient } from "@supabase/supabase-js";
import {
  isProjectMemberRole,
  PROJECT_MEMBER_ROLES,
  type ProjectMemberRole,
} from "@/lib/create/project-access";

export { isProjectMemberRole, PROJECT_MEMBER_ROLES, type ProjectMemberRole };

export function projectMemberRoleLabel(role: string): string {
  switch (role) {
    case "admin":
      return "Admin";
    case "editor":
      return "Editor";
    case "viewer":
      return "Viewer";
    default:
      return role;
  }
}

export type ProjectMemberRow = {
  project_id: string;
  user_id: string;
  role: ProjectMemberRole;
  invited_by: string | null;
  created_at: string;
  updated_at: string;
};

type AdminAccess =
  | { ok: true; isOwner: true; project: { id: string; owner_id: string } }
  | { ok: true; isOwner: false; project: { id: string; owner_id: string }; role: "admin" }
  | { ok: false };

/**
 * May this caller manage project_members (invite, change role, remove) for this project?
 * Owner always may. Otherwise the caller must hold an active project_members row with the
 * "admin" seat — mirrors public.can_access_project(project_id, 'admin') exactly, so the app
 * layer and the RLS policies that ultimately gate the writes agree on who is an admin.
 */
export async function assertProjectAdminAccess(
  supabase: SupabaseClient,
  opts: { userId: string; projectId: string },
): Promise<AdminAccess> {
  const { data: project, error } = await supabase
    .from("projects")
    .select("id, owner_id")
    .eq("id", opts.projectId)
    .maybeSingle();

  if (error) {
    throw new Error(`Project lookup failed: ${error.message}`);
  }
  if (!project) return { ok: false };

  if (project.owner_id === opts.userId) {
    return { ok: true, isOwner: true, project };
  }

  const { data: allowed, error: rpcError } = await supabase.rpc("can_access_project", {
    p_project_id: opts.projectId,
    p_minimum: "admin",
  });

  if (rpcError) {
    throw new Error(`Project admin check failed: ${rpcError.message}`);
  }

  if (!allowed) return { ok: false };

  return { ok: true, isOwner: false, project, role: "admin" };
}

/** List current direct collaborators (not the owner, who is not a project_members row). */
export async function listProjectMembers(
  supabase: SupabaseClient,
  projectId: string,
): Promise<{ members: ProjectMemberRow[] } | { error: string }> {
  const { data, error } = await supabase
    .from("project_members")
    .select("project_id, user_id, role, invited_by, created_at, updated_at")
    .eq("project_id", projectId)
    .order("created_at", { ascending: true });

  if (error) {
    return {
      error: error.message?.includes("does not exist")
        ? "Apply the project collaboration migrations for project_members."
        : error.message,
    };
  }
  return { members: (data ?? []) as ProjectMemberRow[] };
}

/**
 * Change an existing collaborator's role. Cannot target the owner (not a members row) and
 * relies on the "Admins update memberships" RLS policy to enforce the caller is an admin.
 */
export async function updateProjectMemberRole(
  supabase: SupabaseClient,
  opts: { projectId: string; userId: string; role: ProjectMemberRole },
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isProjectMemberRole(opts.role)) {
    return { ok: false, error: "Invalid role." };
  }
  const { data, error } = await supabase
    .from("project_members")
    .update({ role: opts.role, updated_at: new Date().toISOString() })
    .eq("project_id", opts.projectId)
    .eq("user_id", opts.userId)
    .select("user_id")
    .maybeSingle();

  if (error) {
    return { ok: false, error: "Could not update this collaborator's role." };
  }
  if (!data) {
    return {
      ok: false,
      error: "Collaborator not found, or you cannot change their role.",
    };
  }
  return { ok: true };
}

/** Remove a collaborator. Relies on the "Admins remove memberships" RLS policy. */
export async function removeProjectMember(
  supabase: SupabaseClient,
  opts: { projectId: string; userId: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from("project_members")
    .delete()
    .eq("project_id", opts.projectId)
    .eq("user_id", opts.userId)
    .select("user_id")
    .maybeSingle();

  if (error) {
    return { ok: false, error: "Could not remove this collaborator." };
  }
  if (!data) {
    return { ok: false, error: "Collaborator not found, or you cannot remove them." };
  }
  return { ok: true };
}
