"use client";

import { useEffect, useState } from "react";
import { mergeSiteCommerce, type SiteCommerce } from "@/lib/create/site-commerce";
import { KEBU } from "@/lib/kebu-brand";

type Mailbox = { id: string; address: string; display_name: string; mailbox_type: string };

/**
 * Settings for the Yande customer-service widget on the live shop site:
 * on/off, where escalations forward (email / WhatsApp / both), which real
 * mailbox is the default, which phrases trigger a forward, and keyword →
 * mailbox department routing (ties into Kebu Mail's shipping@/support@
 * mailboxes).
 */
export function ShopAssistantPanel({
  projectId,
  commerce,
  onSaved,
}: {
  projectId: string;
  commerce: SiteCommerce;
  onSaved: (next: SiteCommerce) => void;
}) {
  const [draft, setDraft] = useState<SiteCommerce>(() => mergeSiteCommerce(commerce));
  const [mailboxes, setMailboxes] = useState<Mailbox[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/projects/${projectId}/mailboxes`, { credentials: "include" });
        const data = await res.json().catch(() => ({}));
        if (!cancelled && res.ok && Array.isArray(data.mailboxes)) setMailboxes(data.mailboxes as Mailbox[]);
      } catch {
        /* optional */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  function patch(partial: Partial<SiteCommerce>) {
    setDraft((prev) => mergeSiteCommerce(partial, prev));
  }

  function addRoute() {
    patch({ assistantDepartmentRoutes: [...draft.assistantDepartmentRoutes, { keyword: "", mailboxId: mailboxes[0]?.id ?? "" }] });
  }
  function updateRoute(i: number, partial: Partial<{ keyword: string; mailboxId: string }>) {
    const next = draft.assistantDepartmentRoutes.map((r, idx) => (idx === i ? { ...r, ...partial } : r));
    patch({ assistantDepartmentRoutes: next });
  }
  function removeRoute(i: number) {
    patch({ assistantDepartmentRoutes: draft.assistantDepartmentRoutes.filter((_, idx) => idx !== i) });
  }

  async function save() {
    setBusy(true);
    setNote(null);
    setError(null);
    try {
      const next = mergeSiteCommerce(draft);
      const res = await fetch(`/api/projects/${projectId}/settings`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seo: { commerce: next } }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Could not save Yande assistant settings.");
        return;
      }
      const saved = mergeSiteCommerce((data.project?.seo as { commerce?: unknown } | undefined)?.commerce, next);
      setDraft(saved);
      onSaved(saved);
      setNote("Saved. Publish your site so visitors see the updated widget.");
    } catch {
      setError("Network error.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-bold" style={{ color: KEBU.black }}>
          Yande — shop assistant
        </h2>
        <p className="mt-1 text-xs max-w-xl" style={{ color: KEBU.muted }}>
          A chat bubble on your live site that answers from your real product catalog. When a visitor needs
          you directly, Yande forwards it to the channel you choose below — for real, not a canned reply.
        </p>
      </div>

      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={draft.assistantEnabled}
          onChange={(e) => patch({ assistantEnabled: e.target.checked })}
        />
        <span className="text-sm font-semibold" style={{ color: KEBU.black }}>
          Show the Yande chat widget on my live site
        </span>
      </label>

      {draft.assistantEnabled ? (
        <>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider mb-2" style={{ color: KEBU.black }}>
              Forward escalations to
            </p>
            <div className="flex gap-2">
              {(["email", "whatsapp", "both"] as const).map((ch) => (
                <button
                  key={ch}
                  type="button"
                  onClick={() => patch({ assistantForwardChannel: ch })}
                  className="rounded-full px-3 py-1.5 text-[11px] font-bold"
                  style={{
                    background: draft.assistantForwardChannel === ch ? KEBU.orange : "transparent",
                    color: draft.assistantForwardChannel === ch ? KEBU.white : KEBU.muted,
                    border: `1px solid ${draft.assistantForwardChannel === ch ? KEBU.orange : KEBU.border}`,
                  }}
                >
                  {ch === "email" ? "Business Mail" : ch === "whatsapp" ? "WhatsApp" : "Both"}
                </button>
              ))}
            </div>
          </div>

          {(draft.assistantForwardChannel === "email" || draft.assistantForwardChannel === "both") && (
            <label className="block text-[10px] font-bold uppercase tracking-wider">
              Default mailbox
              <select
                className="mt-1 block w-full max-w-sm rounded-lg border px-2 py-1.5 text-xs normal-case tracking-normal"
                value={draft.assistantMailboxId}
                onChange={(e) => patch({ assistantMailboxId: e.target.value })}
              >
                <option value="">Auto (first business mailbox, or your personal Mail)</option>
                {mailboxes.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.address}
                    {m.display_name ? ` — ${m.display_name}` : ""}
                  </option>
                ))}
              </select>
              {mailboxes.length === 0 ? (
                <p className="mt-1 text-[11px] normal-case tracking-normal" style={{ color: KEBU.muted }}>
                  No mailboxes yet. Create one under Business Mail, or Yande forwards to your personal Mail.
                </p>
              ) : null}
            </label>
          )}

          {(draft.assistantForwardChannel === "whatsapp" || draft.assistantForwardChannel === "both") && (
            <label className="block text-[10px] font-bold uppercase tracking-wider">
              WhatsApp number for forwards
              <input
                className="mt-1 block w-full max-w-sm rounded-lg border px-2 py-1.5 text-xs normal-case tracking-normal"
                value={draft.assistantWhatsApp}
                onChange={(e) => patch({ assistantWhatsApp: e.target.value })}
                placeholder="e.g. 221771234567"
              />
              <p className="mt-1 text-[11px] normal-case tracking-normal" style={{ color: KEBU.muted }}>
                Leave blank to use your order WhatsApp number. You get a tap-to-open WhatsApp link with the
                message — Kebu never sends WhatsApp messages for you.
              </p>
            </label>
          )}

          <label className="block text-[10px] font-bold uppercase tracking-wider">
            Forward when the message contains (comma-separated)
            <textarea
              className="mt-1 block w-full rounded-lg border px-2 py-1.5 text-xs normal-case tracking-normal"
              rows={2}
              value={draft.assistantEscalationKeywords}
              onChange={(e) => patch({ assistantEscalationKeywords: e.target.value })}
            />
          </label>

          <label className="block text-[10px] font-bold uppercase tracking-wider">
            Opening message (optional)
            <input
              className="mt-1 block w-full rounded-lg border px-2 py-1.5 text-xs normal-case tracking-normal"
              value={draft.assistantGreeting}
              onChange={(e) => patch({ assistantGreeting: e.target.value })}
              placeholder="e.g. Hi! I'm Yande, here to help with sizing, delivery, or anything else."
            />
          </label>

          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider mb-2" style={{ color: KEBU.black }}>
              Route by department (optional)
            </p>
            <p className="mb-2 text-[11px]" style={{ color: KEBU.muted }}>
              First matching keyword wins and forwards to that mailbox instead of the default above —
              e.g. "shipping" → shipping@yourdomain, "refund" → support@yourdomain.
            </p>
            <div className="space-y-2">
              {draft.assistantDepartmentRoutes.map((route, i) => (
                <div key={i} className="flex gap-2">
                  <input
                    className="flex-1 rounded-lg border px-2 py-1.5 text-xs"
                    placeholder="keyword"
                    value={route.keyword}
                    onChange={(e) => updateRoute(i, { keyword: e.target.value })}
                  />
                  <select
                    className="flex-1 rounded-lg border px-2 py-1.5 text-xs"
                    value={route.mailboxId}
                    onChange={(e) => updateRoute(i, { mailboxId: e.target.value })}
                  >
                    <option value="">Choose mailbox…</option>
                    {mailboxes.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.address}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => removeRoute(i)}
                    className="rounded-full border px-2 text-[11px] font-bold"
                    aria-label="Remove route"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={addRoute}
              disabled={draft.assistantDepartmentRoutes.length >= 10 || mailboxes.length === 0}
              className="mt-2 text-[11px] font-bold underline disabled:opacity-40"
              style={{ color: KEBU.orange }}
            >
              + Add department route
            </button>
          </div>
        </>
      ) : null}

      {note ? <p className="text-xs" style={{ color: KEBU.muted }}>{note}</p> : null}
      {error ? <p className="text-xs" style={{ color: "#8B1E1E" }}>{error}</p> : null}

      <button
        type="button"
        disabled={busy}
        onClick={() => void save()}
        className="rounded-full px-5 py-2 text-xs font-bold text-white disabled:opacity-50"
        style={{ background: KEBU.orange }}
      >
        {busy ? "Saving…" : "Save Yande settings"}
      </button>
    </div>
  );
}
