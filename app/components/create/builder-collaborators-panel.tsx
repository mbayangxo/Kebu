"use client";
import { useCallback, useEffect, useState } from "react";
import { GalaxyPanelHeader, GalaxyStatus } from "@/app/components/galaxy/editor-primitives";

type RoleOpt = { id: string; label: string };
type MemberRow = { project_id: string; user_id: string; role: string; created_at: string };
type InviteRow = {
  id: string;
  email: string;
  role: string;
  roleLabel: string;
  status: string;
  message: string | null;
  expiresAt: string;
  acceptPath: string;
};

/**
 * Builder "Team" panel — invite/manage project collaborators (public.project_members).
 * Follows the same roster + invite-by-email + pending-invites shape as
 * app/components/business/business-team-panel.tsx, extended with the role-change and
 * remove actions that feature actually needs (the business panel has neither yet).
 */
export function BuilderCollaboratorsPanel({ projectId }: { projectId: string }) {
  const [members, setMembers] = useState<MemberRow[]>([]);
  const [invites, setInvites] = useState<InviteRow[]>([]);
  const [roles, setRoles] = useState<RoleOpt[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [yourRole, setYourRole] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("editor");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [lastLink, setLastLink] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/collaborators`, { credentials: "include" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Could not load collaborators.");
        return;
      }
      setMembers(Array.isArray(data.members) ? data.members : []);
      setInvites(Array.isArray(data.invites) ? data.invites : []);
      setRoles(Array.isArray(data.roles) ? data.roles : []);
      setCanManage(data.canManage === true);
      setYourRole(typeof data.yourRole === "string" ? data.yourRole : null);
      if (typeof data.warning === "string" && data.warning) setError(data.warning);
    } catch {
      setError("Network error.");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function sendInvite() {
    setBusy(true);
    setHint(null);
    setError(null);
    setLastLink(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/collaborators`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, role, message }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Invite failed.");
        return;
      }
      setHint(typeof data.hint === "string" ? data.hint : "Invite created.");
      if (typeof data.acceptUrl === "string") setLastLink(data.acceptUrl);
      setEmail("");
      setMessage("");
      await load();
    } catch {
      setError("Network error.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(inviteId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/collaborators`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "revoke", inviteId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not revoke this invitation.");
        return;
      }
      setHint("Invitation revoked.");
      await load();
    } catch {
      setError("Network error.");
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(userId: string, newRole: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/collaborators`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_role", userId, role: newRole }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not update this collaborator's role.");
        return;
      }
      await load();
    } catch {
      setError("Network error.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(userId: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/collaborators`, {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not remove this collaborator.");
        return;
      }
      setHint("Collaborator removed.");
      await load();
    } catch {
      setError("Network error.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <GalaxyPanelHeader
        eyebrow="Collaborate"
        title="Team"
        description="Invite people to build this site with you. Roles: Admin manages the team, Editor builds, Viewer can open and preview."
      />
      <div className="px-3 pb-4">
        {loading ? <GalaxyStatus tone="neutral">Loading team…</GalaxyStatus> : null}
        {error ? <GalaxyStatus tone="error">{error}</GalaxyStatus> : null}
        {hint ? <GalaxyStatus tone="success">{hint}</GalaxyStatus> : null}

        {!loading && (
          <>
            <h3 className="mt-3 text-[9px] font-black uppercase tracking-[0.14em] text-black/40">
              Members
            </h3>
            <ul className="mt-1.5 space-y-1.5">
              <li className="flex items-center justify-between gap-2 rounded-lg border border-black/[.07] bg-black/[.02] px-2.5 py-1.5 text-[11px]">
                <span className="truncate text-black/70">Owner</span>
                <span className="rounded-full bg-black/[.06] px-2 py-0.5 text-[9px] font-semibold text-black/50">
                  Owner
                </span>
              </li>
              {members.map((m) => (
                <li
                  key={m.user_id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-black/[.07] px-2.5 py-1.5 text-[11px]"
                >
                  <span className="truncate text-black/70" title={m.user_id}>
                    {m.user_id.slice(0, 8)}…
                  </span>
                  {canManage ? (
                    <span className="flex items-center gap-1.5">
                      <select
                        className="rounded-md border border-black/10 bg-white px-1.5 py-1 text-[10px]"
                        value={m.role}
                        disabled={busy}
                        onChange={(e) => void changeRole(m.user_id, e.target.value)}
                      >
                        {(roles.length ? roles : [{ id: m.role, label: m.role }]).map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={busy}
                        className="text-[9px] font-bold uppercase tracking-wider text-red-700 hover:underline"
                        onClick={() => void remove(m.user_id)}
                      >
                        Remove
                      </button>
                    </span>
                  ) : (
                    <span className="rounded-full bg-black/[.06] px-2 py-0.5 text-[9px] font-semibold text-black/50">
                      {roles.find((r) => r.id === m.role)?.label ?? m.role}
                    </span>
                  )}
                </li>
              ))}
              {members.length === 0 ? (
                <li className="text-[11px] text-black/40">No collaborators yet.</li>
              ) : null}
            </ul>

            {canManage ? (
              <>
                <h3 className="mt-4 text-[9px] font-black uppercase tracking-[0.14em] text-black/40">
                  Invite someone
                </h3>
                <div className="mt-1.5 flex flex-col gap-2">
                  <input
                    type="email"
                    className="min-h-9 rounded-lg border border-black/10 bg-white px-2.5 text-xs outline-none focus:border-[#FF6A00]"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="collaborator@example.com"
                  />
                  <div className="flex gap-2">
                    <select
                      className="min-h-9 flex-1 rounded-lg border border-black/10 bg-white px-2 text-xs"
                      value={role}
                      onChange={(e) => setRole(e.target.value)}
                    >
                      {(roles.length ? roles : [{ id: "editor", label: "Editor" }]).map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={busy || !email.trim()}
                      onClick={() => void sendInvite()}
                      className="rounded-lg bg-black px-3 text-[10px] font-bold text-white disabled:opacity-50"
                    >
                      Invite
                    </button>
                  </div>
                  <input
                    className="min-h-9 rounded-lg border border-black/10 bg-white px-2.5 text-xs outline-none focus:border-[#FF6A00]"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Note (optional)"
                    maxLength={400}
                  />
                </div>
                {lastLink ? (
                  <p className="mt-2 break-all text-[10px] text-[#FF6A00]">{lastLink}</p>
                ) : null}

                {invites.length > 0 ? (
                  <>
                    <h3 className="mt-4 text-[9px] font-black uppercase tracking-[0.14em] text-black/40">
                      Pending invites
                    </h3>
                    <ul className="mt-1.5 space-y-1.5">
                      {invites.map((i) => (
                        <li
                          key={i.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-black/[.07] bg-black/[.02] px-2.5 py-1.5 text-[11px]"
                        >
                          <span className="truncate text-black/70">
                            {i.email} · {i.roleLabel}
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            className="text-[9px] font-bold uppercase tracking-wider text-red-700 hover:underline"
                            onClick={() => void revoke(i.id)}
                          >
                            Revoke
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}
              </>
            ) : (
              <p className="mt-3 text-[11px] text-black/40">
                {yourRole === "viewer"
                  ? "You have read-only access to this project."
                  : "Only the owner or a Team admin can invite or manage collaborators."}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
