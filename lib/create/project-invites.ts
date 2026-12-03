import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendCampaignEmail } from "@/lib/email/send-campaign";
import { appBaseUrl } from "@/lib/business/assert-manager";
import { isProjectMemberRole, type ProjectMemberRole } from "@/lib/create/project-access";
import { projectMemberRoleLabel } from "@/lib/create/project-members";

export { projectMemberRoleLabel };

// Project names and recipient addresses are plain text, even inside email HTML.
function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[character]!,
  );
}

export function newInviteToken(): string {
  return randomBytes(24).toString("base64url");
}

export type ProjectInviteRow = {
  id: string;
  email: string;
  role: ProjectMemberRole;
  status: "pending" | "accepted" | "revoked" | "expired";
  message: string | null;
  expires_at: string;
  accepted_at: string | null;
  created_at: string;
  token: string;
};

export async function listProjectInvites(
  supabase: SupabaseClient,
  projectId: string,
): Promise<{ invites: ProjectInviteRow[]; error?: string }> {
  const { data, error } = await supabase
    .from("project_invites")
    .select("id, email, role, status, message, expires_at, accepted_at, created_at, token")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) {
    return {
      invites: [],
      error: error.message?.includes("does not exist")
        ? "Apply the project collaboration migration for project_invites."
        : error.message,
    };
  }
  return { invites: (data ?? []) as ProjectInviteRow[] };
}

export async function createProjectInvite(
  supabase: SupabaseClient,
  opts: {
    projectId: string;
    email: string;
    role: ProjectMemberRole;
    invitedBy: string;
    message?: string;
    projectTitle: string;
  },
): Promise<
  | { ok: true; inviteId: string; token: string; acceptUrl: string; emailed: boolean }
  | { ok: false; error: string }
> {
  const email = opts.email.trim().toLowerCase();
  if (!email.includes("@")) return { ok: false, error: "Enter a valid email." };
  if (!isProjectMemberRole(opts.role)) return { ok: false, error: "Invalid role." };

  const { data: pending } = await supabase
    .from("project_invites")
    .select("id")
    .eq("project_id", opts.projectId)
    .eq("status", "pending")
    .ilike("email", email)
    .maybeSingle();

  if (pending) {
    return { ok: false, error: "A pending invite already exists for this email." };
  }

  const token = newInviteToken();
  const { data: row, error } = await supabase
    .from("project_invites")
    .insert({
      project_id: opts.projectId,
      email,
      role: opts.role,
      token,
      status: "pending",
      invited_by: opts.invitedBy,
      message: (opts.message ?? "").slice(0, 400),
      expires_at: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
    })
    .select("id, token")
    .single();

  if (error || !row) {
    return {
      ok: false,
      error: error?.message?.includes("does not exist")
        ? "Apply the project collaboration migration for project_invites."
        : error?.message || "Could not create invite.",
    };
  }

  const acceptUrl = `${appBaseUrl()}/invite/project/${row.token}`;
  let emailed = false;
  const from =
    process.env.RESEND_FROM_EMAIL?.trim() ||
    process.env.CAMPAIGN_FROM_EMAIL?.trim() ||
    "team@kebu.africa";
  const text = [
    `You were invited to collaborate on "${opts.projectTitle}" on Kebu as ${projectMemberRoleLabel(opts.role)}.`,
    opts.message?.trim() ? `\nNote: ${opts.message.trim()}` : "",
    `\nAccept here (sign in with ${email}):\n${acceptUrl}`,
    "\nThis link expires in 14 days.",
  ].join("");

  emailed = await sendCampaignEmail({
    to: email,
    from,
    fromName: opts.projectTitle.slice(0, 60),
    subject: `Collaborate on ${opts.projectTitle} — Kebu`,
    text,
    html: `<p>You were invited to collaborate on <strong>${escapeHtml(opts.projectTitle)}</strong> as <strong>${escapeHtml(projectMemberRoleLabel(opts.role))}</strong>.</p>
<p><a href="${escapeHtml(acceptUrl)}">Accept invite</a></p>
<p>Sign in with <strong>${escapeHtml(email)}</strong>. Link expires in 14 days.</p>`,
  });

  return { ok: true, inviteId: row.id, token: row.token, acceptUrl, emailed };
}

export async function revokeProjectInvite(
  supabase: SupabaseClient,
  opts: { projectId: string; inviteId: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from("project_invites")
    .update({ status: "revoked", updated_at: new Date().toISOString() })
    .eq("id", opts.inviteId)
    .eq("project_id", opts.projectId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: "Could not revoke this invitation." };
  if (!data) {
    return {
      ok: false,
      error: "Invitation is no longer pending or you cannot revoke it. Refresh its status.",
    };
  }
  return { ok: true };
}

export async function acceptProjectInvite(
  supabase: SupabaseClient,
  opts: { token: string },
): Promise<
  | { ok: true; projectId: string; role: string }
  | { ok: false; error: string; status?: number }
> {
  // The authenticated RPC derives identity/email itself and atomically commits membership,
  // invitation consumption and audit. Never fall back to separate writes (see
  // private.accept_project_invite in 20261202000000_project_collaboration_invites.sql).
  const { data, error } = await supabase.rpc("accept_project_invite", {
    p_token: opts.token,
  });
  if (error) {
    return {
      ok: false,
      error: "Project invitation acceptance is unavailable. Please retry or contact support.",
      status: 503,
    };
  }
  if (!data || typeof data.ok !== "boolean") {
    return { ok: false, error: "Could not verify the invitation result.", status: 503 };
  }
  return data as
    | { ok: true; projectId: string; role: string }
    | { ok: false; error: string; status: number };
}
