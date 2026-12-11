import { NextRequest, NextResponse } from "next/server";
import { requireUser, logCreate } from "@/lib/create/auth";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { assertProjectEditorAccess } from "@/lib/create/project-access";
import {
  assertProjectAdminAccess,
  isProjectMemberRole,
  listProjectMembers,
  projectMemberRoleLabel,
  PROJECT_MEMBER_ROLES,
  removeProjectMember,
  updateProjectMemberRole,
} from "@/lib/create/project-members";
import {
  createProjectInvite,
  listProjectInvites,
  revokeProjectInvite,
  type ProjectInviteRow,
} from "@/lib/create/project-invites";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ id: string }> };

function isUuid(value: string): boolean {
  return /^[0-9a-f-]{36}$/i.test(value);
}

/** Any seated collaborator (including a read-only viewer) may see the roster. */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;
  if (!isUuid(projectId)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  const access = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId,
    select: "id, owner_id, title",
    action: "collaborators.list",
    minimumRole: "viewer",
  });
  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  const isOwner = access.via === "owner";
  const isAdmin = isOwner || (access.via === "member" && access.role === "admin");

  const [membersResult, invitesResult] = await Promise.all([
    listProjectMembers(supabase, projectId),
    isAdmin
      ? listProjectInvites(supabase, projectId)
      : Promise.resolve({ invites: [] as ProjectInviteRow[], error: undefined as string | undefined }),
  ]);

  if ("error" in membersResult) {
    return NextResponse.json({ error: "Could not load collaborators." }, { status: 503 });
  }

  return NextResponse.json({
    ownerId: access.project.owner_id,
    members: membersResult.members,
    invites: isAdmin
      ? invitesResult.invites
          .filter((i) => i.status === "pending")
          .map((i) => ({
            id: i.id,
            email: i.email,
            role: i.role,
            roleLabel: projectMemberRoleLabel(i.role),
            status: i.status,
            message: i.message,
            expiresAt: i.expires_at,
            acceptPath: `/invite/project/${i.token}`,
          }))
      : [],
    canManage: isAdmin,
    yourRole: isOwner ? "owner" : access.via === "member" ? access.role ?? null : null,
    roles: PROJECT_MEMBER_ROLES.map((r) => ({ id: r, label: projectMemberRoleLabel(r) })),
    warning: isAdmin ? invitesResult.error : undefined,
  });
}

/** Invite a collaborator by email. Owner or an existing project_members "admin" only. */
export async function POST(req: NextRequest, { params }: Params) {
  const csrf = assertSameOriginMutation(req);
  if (csrf) return csrf;
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;
  if (!isUuid(projectId)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  const admin = await assertProjectAdminAccess(supabase, { userId: user.id, projectId });
  if (!admin.ok) {
    return NextResponse.json({ error: "You cannot invite collaborators to this project." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const rec = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const email = typeof rec.email === "string" ? rec.email : "";
  const role = typeof rec.role === "string" ? rec.role : "";
  const message = typeof rec.message === "string" ? rec.message : "";

  if (!isProjectMemberRole(role)) {
    return NextResponse.json({ error: "Invalid role." }, { status: 400 });
  }

  const { data: project } = await supabase
    .from("projects")
    .select("id, title")
    .eq("id", projectId)
    .maybeSingle();
  if (!project) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  const result = await createProjectInvite(supabase, {
    projectId,
    email,
    role,
    invitedBy: user.id,
    message,
    projectTitle: project.title || "a Kebu site",
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  logCreate("create.project_collaborator_invited", {
    userId: user.id,
    projectId,
    inviteId: result.inviteId,
    role,
    emailed: result.emailed,
  });

  return NextResponse.json({
    ok: true,
    inviteId: result.inviteId,
    acceptUrl: result.acceptUrl,
    emailed: result.emailed,
    hint: result.emailed
      ? "Invite email sent."
      : "Invite created. Copy the link — Resend is not configured for email.",
  });
}

/** Change a collaborator's role, or revoke a pending invite. Admin/owner only. */
export async function PATCH(req: NextRequest, { params }: Params) {
  const csrf = assertSameOriginMutation(req);
  if (csrf) return csrf;
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;
  if (!isUuid(projectId)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  const admin = await assertProjectAdminAccess(supabase, { userId: user.id, projectId });
  if (!admin.ok) {
    return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const rec = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const action = typeof rec.action === "string" ? rec.action : "";

  if (action === "revoke") {
    const inviteId = typeof rec.inviteId === "string" ? rec.inviteId : "";
    if (!isUuid(inviteId)) {
      return NextResponse.json({ error: "Invalid revoke request." }, { status: 400 });
    }
    const result = await revokeProjectInvite(supabase, { projectId, inviteId });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (action === "update_role") {
    const userId = typeof rec.userId === "string" ? rec.userId : "";
    const role = typeof rec.role === "string" ? rec.role : "";
    if (!isUuid(userId) || !isProjectMemberRole(role)) {
      return NextResponse.json({ error: "Invalid role update request." }, { status: 400 });
    }
    const result = await updateProjectMemberRole(supabase, { projectId, userId, role });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
    logCreate("create.project_collaborator_role_changed", { userId: user.id, projectId, targetUserId: userId, role });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}

/** Remove a collaborator. Admin/owner only. */
export async function DELETE(req: NextRequest, { params }: Params) {
  const csrf = assertSameOriginMutation(req);
  if (csrf) return csrf;
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;
  if (!isUuid(projectId)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  const admin = await assertProjectAdminAccess(supabase, { userId: user.id, projectId });
  if (!admin.ok) {
    return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  const rec = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const userId = typeof rec.userId === "string" ? rec.userId : "";
  if (!isUuid(userId)) {
    return NextResponse.json({ error: "Invalid collaborator id." }, { status: 400 });
  }

  const result = await removeProjectMember(supabase, { projectId, userId });
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  logCreate("create.project_collaborator_removed", { userId: user.id, projectId, targetUserId: userId });
  return NextResponse.json({ ok: true });
}
