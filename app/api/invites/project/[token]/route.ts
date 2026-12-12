import { NextResponse } from "next/server";
import { requireUser, logCreate } from "@/lib/create/auth";
import { createServiceClient } from "@/lib/opportunity/admin";
import { acceptProjectInvite, projectMemberRoleLabel } from "@/lib/create/project-invites";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ token: string }> };

/** Public invite preview (no secrets beyond email/role/project title). */
export async function GET(_req: Request, { params }: Params) {
  const { token } = await params;
  if (!token || token.length < 20) {
    return NextResponse.json({ error: "Invalid invite." }, { status: 400 });
  }
  const admin = createServiceClient();
  if (!admin) {
    return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
  }

  const { data: invite } = await admin
    .from("project_invites")
    .select("email, role, status, expires_at, project_id")
    .eq("token", token)
    .maybeSingle();

  if (!invite) {
    return NextResponse.json({ error: "Invite not found." }, { status: 404 });
  }

  const { data: project } = await admin
    .from("projects")
    .select("id, title")
    .eq("id", invite.project_id)
    .maybeSingle();

  return NextResponse.json({
    email: invite.email,
    role: invite.role,
    roleLabel: projectMemberRoleLabel(invite.role),
    status: invite.status,
    expiresAt: invite.expires_at,
    projectTitle: project?.title ?? "a Kebu site",
  });
}

/** Accept invite — must be signed in as the invited email. */
export async function POST(req: Request, { params }: Params) {
  const csrf = assertSameOriginMutation(req);
  if (csrf) return csrf;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { user, supabase } = auth;
  const { token } = await params;

  const result = await acceptProjectInvite(supabase, { token });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status ?? 400 });
  }

  logCreate("create.project_collaborator_invite_accepted", {
    userId: user.id,
    projectId: result.projectId,
    role: result.role,
  });

  return NextResponse.json({
    ok: true,
    projectId: result.projectId,
    role: result.role,
    redirectTo: `/create/${result.projectId}`,
  });
}
