"use client";

import { useCallback, useEffect, useState } from "react";
import { KEBU } from "@/lib/kebu-brand";

type EmployeeMailbox = {
  id: string;
  address: string;
  displayName: string;
  isActive: boolean;
  ownerUserId: string | null;
  ownerName: string | null;
  ownerEmail: string | null;
};
type Candidate = { userId: string; role: string; name: string | null; email: string | null };
type EmployeeMailState = {
  businessId: string;
  canManage: boolean;
  mailboxes: EmployeeMailbox[];
  candidates: Candidate[];
};

function personLabel(person: { name: string | null; email: string | null }) {
  return person.name?.trim() || person.email || "Unnamed teammate";
}

export function EmployeeMailboxManager({ onMailboxCreated }: { onMailboxCreated?: () => void }) {
  const [state, setState] = useState<EmployeeMailState | null>(null);
  const [verifiedDomain, setVerifiedDomain] = useState<{ id: string; domain: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [selectedUserId, setSelectedUserId] = useState("");
  const [localPart, setLocalPart] = useState("");
  const [displayName, setDisplayName] = useState("");

  const load = useCallback(async () => {
    setError(null);
    const [employeeRes, businessRes] = await Promise.all([
      fetch("/api/mail/employees", { credentials: "include" }),
      fetch("/api/mail/business", { credentials: "include" }),
    ]);
    const employeeData = await employeeRes.json().catch(() => ({}));
    if (!employeeRes.ok) {
      setError(employeeData.error || "Could not load employee mailboxes.");
      return;
    }
    setState(employeeData as EmployeeMailState);
    setSelectedUserId((current) => current || (employeeData.candidates?.[0]?.userId ?? ""));

    const businessData = await businessRes.json().catch(() => ({}));
    if (businessRes.ok) {
      const verified = (businessData.mailDomains ?? []).find((domain: { status: string }) => domain.status === "verified");
      setVerifiedDomain(verified ? { id: verified.id, domain: verified.domain } : null);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function action(payload: Record<string, unknown>, key: string) {
    if (busy) return;
    setBusy(key);
    setError(null);
    const res = await fetch("/api/mail/employees", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(null);
    if (!res.ok) {
      setError(data.error || "Employee mailbox action failed.");
      return;
    }
    await load();
    if (payload.action === "create") onMailboxCreated?.();
  }

  function createMailbox() {
    if (!verifiedDomain || !selectedUserId || !localPart.trim() || !displayName.trim()) return;
    void action(
      { action: "create", userId: selectedUserId, mailDomainId: verifiedDomain.id, localPart, displayName },
      "create",
    ).then(() => {
      setLocalPart("");
      setDisplayName("");
    });
  }

  if (!state && !error) {
    return <p className="text-[10px]" style={{ color: KEBU.muted }}>Loading employee mailboxes…</p>;
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="text-[9px] font-black uppercase tracking-[.14em]" style={{ color: KEBU.orange }}>Employee Mailboxes</p>
        <h2 className="mt-1 text-lg font-black">One real address per person</h2>
        <p className="mt-1 text-[10px] leading-relaxed" style={{ color: KEBU.muted }}>
          Give a specific teammate their own address under this business's verified domain — e.g. <strong>amina@yourcompany.com</strong>.
          Only they (and business mail admins) can read or send from it. This is different from a shared mailbox like <strong>support@</strong>,
          which many people access at once.
        </p>
      </div>

      {error ? (
        <div className="rounded-xl border px-3 py-2 text-[10px]" style={{ borderColor: KEBU.status.errorBorder, background: KEBU.status.errorBg, color: KEBU.status.errorText }}>
          {error}
        </div>
      ) : null}

      {state?.canManage ? (
        <section className="rounded-[16px] border p-3" style={{ borderColor: KEBU.borders.default }}>
          <p className="text-[10px] font-black">Assign a new employee mailbox</p>
          {!verifiedDomain ? (
            <p className="mt-2 text-[10px]" style={{ color: KEBU.muted }}>
              Verify a business mail domain in Business Mail settings first — employee mailboxes need a verified domain to live under.
            </p>
          ) : !state.candidates.length ? (
            <p className="mt-2 text-[10px]" style={{ color: KEBU.muted }}>
              Every active teammate already has an employee mailbox.
            </p>
          ) : (
            <>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <select
                  value={selectedUserId}
                  onChange={(event) => setSelectedUserId(event.target.value)}
                  className="min-h-10 rounded-xl border bg-white px-2 text-[10px] font-bold"
                  style={{ borderColor: KEBU.borders.default }}
                  aria-label="Teammate to assign"
                >
                  {state.candidates.map((candidate) => (
                    <option key={candidate.userId} value={candidate.userId}>{personLabel(candidate)}</option>
                  ))}
                </select>
                <input
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  placeholder="Display name"
                  className="min-h-10 rounded-xl border bg-white px-3 text-[10px] font-bold outline-none"
                  style={{ borderColor: KEBU.borders.default }}
                />
              </div>
              <div className="mt-2 flex min-h-10 items-center rounded-xl border bg-white" style={{ borderColor: KEBU.borders.default }}>
                <input
                  value={localPart}
                  onChange={(event) => setLocalPart(event.target.value)}
                  placeholder="amina"
                  className="min-w-0 flex-1 bg-transparent px-3 text-[10px] font-bold outline-none"
                  aria-label="Email address local part"
                />
                <span className="pr-3 text-[9px]" style={{ color: KEBU.muted }}>@{verifiedDomain.domain}</span>
              </div>
              <button
                type="button"
                disabled={!selectedUserId || !localPart.trim() || !displayName.trim() || Boolean(busy)}
                onClick={createMailbox}
                className="mt-3 rounded-full px-4 py-2 text-[9px] font-black uppercase tracking-wide text-white disabled:opacity-35"
                style={{ background: "linear-gradient(90deg,#FF6A00,#FF1F1F)" }}
              >
                {busy === "create" ? "Creating…" : "Create employee mailbox →"}
              </button>
            </>
          )}
        </section>
      ) : null}

      {(state?.mailboxes ?? []).length === 0 ? (
        <p className="text-[10px]" style={{ color: KEBU.muted }}>No employee mailboxes yet.</p>
      ) : null}

      {(state?.mailboxes ?? []).map((mailbox) => (
        <section key={mailbox.id} className="rounded-[16px] border p-3" style={{ borderColor: KEBU.borders.default, opacity: mailbox.isActive ? 1 : 0.55 }}>
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-[10px] font-black">{mailbox.displayName}</p>
              <p className="truncate text-[9px]" style={{ color: KEBU.muted }}>{mailbox.address}</p>
              <p className="mt-0.5 truncate text-[8px]" style={{ color: KEBU.faint }}>
                {mailbox.ownerName?.trim() || mailbox.ownerEmail || "Unassigned"}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span
                className="rounded-full px-2 py-1 text-[8px] font-black uppercase tracking-wide"
                style={{
                  background: mailbox.isActive ? "rgba(34,142,70,.12)" : "rgba(0,0,0,.06)",
                  color: mailbox.isActive ? "#1F7A3E" : KEBU.muted,
                }}
              >
                {mailbox.isActive ? "Active" : "Deactivated"}
              </span>
              {state?.canManage ? (
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => void action({ action: "set_active", mailboxId: mailbox.id, isActive: !mailbox.isActive }, `toggle-${mailbox.id}`)}
                  className="rounded-full border px-2 py-1 text-[8px] font-bold"
                  style={mailbox.isActive
                    ? { borderColor: KEBU.status.errorBorder, color: KEBU.status.errorText }
                    : { borderColor: KEBU.borders.default }}
                >
                  {mailbox.isActive ? "Deactivate" : "Reactivate"}
                </button>
              ) : null}
            </div>
          </div>
        </section>
      ))}
    </div>
  );
}
