"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AppShell } from "@/app/components/app-shell";
import { Skeleton } from "@/app/components/kebu-skeleton";
import { KEBU } from "@/lib/kebu-brand";

type Business = { id: string; public_kebu_id: string; legal_name: string; trading_name: string | null };

type ThreadListItem = {
  id: string;
  product: string;
  status: "open" | "accepted" | "declined";
  roundCount: number;
  lastMessageAt: string;
  box: "sent" | "received";
  counterparty: { legal_name: string; trading_name: string | null; public_kebu_id: string } | null;
};

const STATUS_STYLE: Record<string, { bg: string; text: string; label: string }> = {
  open: { bg: "rgba(255,85,0,0.1)", text: KEBU.orange, label: "Awaiting reply" },
  accepted: { bg: "rgba(16,122,70,0.1)", text: "#107A46", label: "Accepted" },
  declined: { bg: "rgba(139,30,30,0.08)", text: KEBU.errorText, label: "Declined" },
};

function timeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export default function RfqInboxPage() {
  const [businesses, setBusinesses] = useState<Business[] | null>(null);
  const [activeBusinessId, setActiveBusinessId] = useState("");
  const [box, setBox] = useState<"sent" | "received">("received");
  const [threads, setThreads] = useState<ThreadListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/businesses", { credentials: "include" });
      const data = await res.json().catch(() => ({}));
      const list: Business[] = data.businesses ?? [];
      setBusinesses(list);
      if (list.length) setActiveBusinessId(list[0].id);
    })();
  }, []);

  useEffect(() => {
    if (!activeBusinessId) return;
    setThreads(null);
    setError(null);
    void (async () => {
      const res = await fetch(`/api/b2b/rfq?business=${activeBusinessId}&box=${box}`, { credentials: "include" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "Could not load negotiations.");
        setThreads([]);
        return;
      }
      setThreads(data.threads ?? []);
    })();
  }, [activeBusinessId, box]);

  const activeBusiness = useMemo(() => businesses?.find((b) => b.id === activeBusinessId) ?? null, [businesses, activeBusinessId]);

  return (
    <AppShell title="My negotiations">
      <div className="max-w-3xl mx-auto px-4 py-10">
        <p className="text-[10px] font-bold uppercase tracking-[0.28em] mb-2" style={{ color: KEBU.orange }}>
          Askaan · Negotiations
        </p>
        <h1 className="text-3xl font-bold mb-6" style={{ fontFamily: "var(--font-fraunces)", color: KEBU.black }}>
          Quote requests
        </h1>

        {businesses && businesses.length === 0 ? (
          <div className="rounded-2xl p-10 text-center" style={{ background: KEBU.white, border: `1px dashed ${KEBU.border}` }}>
            <p className="font-bold mb-2" style={{ color: KEBU.black }}>No business yet</p>
            <p className="text-sm mb-5" style={{ color: KEBU.muted }}>
              Register a business to send or receive RFQs on Askaan.
            </p>
            <Link href="/business/register" className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-sm font-bold text-white" style={{ background: KEBU.orange }}>
              Register your business
            </Link>
          </div>
        ) : (
          <>
            {businesses && businesses.length > 1 && (
              <div className="mb-4">
                <select
                  className="px-3.5 py-2 text-sm rounded-xl outline-none"
                  style={{ background: KEBU.white, border: `1px solid ${KEBU.border}`, color: KEBU.black }}
                  value={activeBusinessId}
                  onChange={(e) => setActiveBusinessId(e.target.value)}
                >
                  {businesses.map((b) => (
                    <option key={b.id} value={b.id}>{b.trading_name || b.legal_name}</option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex gap-2 mb-6">
              {(["received", "sent"] as const).map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => setBox(b)}
                  className="px-4 py-2 rounded-full text-xs font-bold uppercase tracking-wider"
                  style={{
                    background: box === b ? KEBU.black : KEBU.white,
                    color: box === b ? KEBU.white : KEBU.muted,
                    border: `1px solid ${KEBU.border}`,
                  }}
                >
                  {b === "received" ? "Received (as seller)" : "Sent (as buyer)"}
                </button>
              ))}
            </div>

            {activeBusiness && (
              <p className="text-[11px] mb-4" style={{ color: KEBU.faint }}>
                Viewing as {activeBusiness.trading_name || activeBusiness.legal_name}
              </p>
            )}

            {threads === null ? (
              <div className="space-y-3">
                {[1, 2, 3].map((i) => <Skeleton key={i} height={76} radius={16} />)}
              </div>
            ) : error ? (
              <p className="text-sm font-bold" style={{ color: KEBU.errorText }}>{error}</p>
            ) : threads.length === 0 ? (
              <div className="rounded-2xl p-10 text-center" style={{ background: KEBU.white, border: `1px dashed ${KEBU.border}` }}>
                <p className="text-sm" style={{ color: KEBU.muted }}>
                  {box === "received" ? "No quote requests received yet." : "You haven't sent any quote requests yet."}
                </p>
                {box === "sent" && (
                  <Link href="/b2b" className="mt-3 inline-block text-xs font-bold" style={{ color: KEBU.orange }}>
                    Browse the Askaan directory →
                  </Link>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                {threads.map((t) => {
                  const style = STATUS_STYLE[t.status];
                  const counterpartyName = t.counterparty?.trading_name || t.counterparty?.legal_name || "Unknown business";
                  return (
                    <Link
                      key={t.id}
                      href={`/b2b/rfq/${t.id}`}
                      className="block rounded-2xl p-4 flex items-center justify-between gap-4"
                      style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-sm truncate" style={{ color: KEBU.black }}>{t.product}</p>
                        <p className="text-xs truncate" style={{ color: KEBU.muted }}>
                          {t.box === "sent" ? "To " : "From "}{counterpartyName} · Round {t.roundCount} · {timeAgo(t.lastMessageAt)}
                        </p>
                      </div>
                      <span
                        className="shrink-0 text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full"
                        style={{ background: style.bg, color: style.text }}
                      >
                        {style.label}
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
