"use client";

import { Factory, type FactoryState } from "./factory";
import { Reviews, type Review } from "./reviews";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/app/components/app-shell";
import { Skeleton } from "@/app/components/kebu-skeleton";
import { KEBU } from "@/lib/kebu-brand";

type BusinessSummary = { id: string; public_kebu_id: string; legal_name: string; trading_name: string | null; country_code?: string };

type Thread = {
  id: string;
  buyerBusinessId: string;
  sellerBusinessId: string;
  product: string;
  status: "open" | "accepted" | "declined";
  roundCount: number;
  waitingOnBusinessId: string | null;
  buyer: BusinessSummary | null;
  seller: BusinessSummary | null;
};

type Message = {
  id: string;
  round: number;
  senderBusinessId: string;
  kind: "request" | "counter" | "accept" | "decline";
  quantity: number | null;
  unit: string | null;
  targetPriceMinor: number | null;
  currency: string;
  terms: string | null;
  note: string | null;
  createdAt: string;
};

const KIND_LABEL: Record<Message["kind"], string> = {
  request: "Requested",
  counter: "Countered",
  accept: "Accepted",
  decline: "Declined",
};

function money(amount: number | null, currency: string): string {
  if (amount == null) return "";
  return `${amount.toLocaleString("en")} ${currency}`;
}

function bizName(b: BusinessSummary | null): string {
  return b?.trading_name || b?.legal_name || "Business";
}

export default function RfqThreadPage() {
  const params = useParams<{ id: string }>();
  const threadId = params.id;

  const [thread, setThread] = useState<Thread | null>(null);
  const [factory, setFactory] = useState<FactoryState | null>(null);
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [roles, setRoles] = useState<Record<string, string>>({});
  const manages = (id: string) => ["founder", "administrator", "store_manager"].includes(roles[id]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [myBusinessIds, setMyBusinessIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [acting, setActing] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("");
  const [targetPrice, setTargetPrice] = useState("");
  const [terms, setTerms] = useState("");
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    const res = await fetch(`/api/b2b/rfq/${threadId}`, { credentials: "include", cache: "no-store" }).catch(() => null);
    if (!res) {
      setError("Connection interrupted. Reload this negotiation to see the latest decisions.");
      setLoading(false);
      return;
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.error ?? "Could not load this negotiation.");
      setLoading(false);
      return;
    }
    setFactory(data.factory ?? null);
    setReviews(data.reviews ?? null);
    setRoles(data.myRoles ?? {});
    setThread(data.thread);
    setMessages(data.messages ?? []);
    setMyBusinessIds(data.myBusinessIds ?? []);
    setLoading(false);
  }, [threadId]);

  useEffect(() => {
    void load();
  }, [load]);

  const myActingBusinessId = thread
    ? myBusinessIds.find((id) => id === thread.waitingOnBusinessId) ?? myBusinessIds.find((id) => id === thread.buyerBusinessId || id === thread.sellerBusinessId) ?? null
    : null;
  const myTurn = Boolean(thread && thread.status === "open" && myBusinessIds.includes(thread.waitingOnBusinessId ?? ""));

  async function respond(action: "counter" | "accept" | "decline") {
    if (!myActingBusinessId) return;
    setFormError(null);
    if (action === "counter") {
      const quantityNum = Number(quantity);
      const priceNum = Number(targetPrice);
      if (!Number.isFinite(quantityNum) || quantityNum <= 0) {
        setFormError("Enter a valid quantity.");
        return;
      }
      if (!Number.isFinite(priceNum) || priceNum < 0) {
        setFormError("Enter a valid target price.");
        return;
      }
      if (!terms.trim()) {
        setFormError("Terms are required for a counter-offer.");
        return;
      }
    }
    setActing(true);
    const res = await fetch(`/api/b2b/rfq/${threadId}/respond`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        actingBusinessId: myActingBusinessId,
        action,
        quantity: action === "counter" ? Math.round(Number(quantity)) : undefined,
        unit: action === "counter" ? unit : undefined,
        targetPriceMinor: action === "counter" ? Math.round(Number(targetPrice)) : undefined,
        currency: "XOF",
        terms: action === "counter" ? terms : undefined,
        note: note || undefined,
      }),
    });
    const data = await res.json().catch(() => ({}));
    setActing(false);
    if (!res.ok) {
      setFormError(data.error ?? "Could not send your response.");
      return;
    }
    setQuantity("");
    setUnit("");
    setTargetPrice("");
    setTerms("");
    setNote("");
    void load();
  }

  if (loading) {
    return (
      <AppShell title="Negotiation">
        <div className="max-w-2xl mx-auto px-4 py-10 space-y-3">
          <Skeleton height={28} width="60%" />
          <Skeleton height={120} radius={16} />
          <Skeleton height={120} radius={16} />
        </div>
      </AppShell>
    );
  }

  if (error || !thread) {
    return (
      <AppShell title="Negotiation">
        <div className="max-w-2xl mx-auto px-4 py-10">
          <div className="rounded-xl p-5" style={{ background: KEBU.errorBg, border: "1px solid rgba(139,30,30,0.15)" }}>
            <p className="text-sm font-bold" style={{ color: KEBU.errorText }}>{error ?? "Negotiation not found."}</p>
          </div>
          <Link href="/b2b/rfq" className="mt-4 inline-block text-xs font-bold" style={{ color: KEBU.orange }}>
            ← Back to negotiations
          </Link>
        </div>
      </AppShell>
    );
  }

  const latest = [...messages].reverse().find((message) => message.targetPriceMinor != null && message.quantity != null);

  return (
    <AppShell title="Negotiation">
      <div className="max-w-2xl mx-auto px-4 py-10">
        <Link href="/b2b/rfq" className="text-xs font-bold mb-4 inline-block" style={{ color: KEBU.muted }}>
          ← My negotiations
        </Link>

        <p className="text-[10px] font-bold uppercase tracking-[0.28em] mb-2" style={{ color: KEBU.orange }}>
          Askaan · Negotiation
        </p>
        <h1 className="text-2xl font-bold mb-1" style={{ fontFamily: "var(--font-fraunces)", color: KEBU.black }}>
          {thread.product}
        </h1>
        <p className="text-sm mb-6" style={{ color: KEBU.muted }}>
          {bizName(thread.buyer)} (buyer) ↔ {bizName(thread.seller)} (seller) · Round {thread.roundCount}
        </p>

        <div className="space-y-3 mb-6">
          {messages.map((m) => {
            const isBuyer = m.senderBusinessId === thread.buyerBusinessId;
            return (
              <div
                key={m.id}
                className="wrap-anywhere rounded-2xl p-4"
                style={{
                  background: isBuyer ? KEBU.white : KEBU.cream,
                  border: `1px solid ${KEBU.border}`,
                  marginLeft: isBuyer ? 0 : "10%",
                  marginRight: isBuyer ? "10%" : 0,
                }}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <p className="text-xs font-bold" style={{ color: KEBU.black }}>
                    {isBuyer ? bizName(thread.buyer) : bizName(thread.seller)} · {KIND_LABEL[m.kind]}
                  </p>
                  <p className="text-[10px]" style={{ color: KEBU.faint }}>Round {m.round}</p>
                </div>
                {(m.kind === "request" || m.kind === "counter") && (
                  <p className="text-sm font-bold mb-1" style={{ color: KEBU.orange }}>
                    {m.quantity?.toLocaleString("en")} {m.unit ?? ""} · {money(m.targetPriceMinor, m.currency)}
                  </p>
                )}
                {m.terms && <p className="text-sm whitespace-pre-wrap" style={{ color: KEBU.black }}>{m.terms}</p>}
                {m.note && <p className="text-xs mt-1 italic whitespace-pre-wrap" style={{ color: KEBU.muted }}>{m.note}</p>}
              </div>
            );
          })}
        </div>

        {thread.status === "accepted" && (
          <div className="rounded-xl p-4 text-center" style={{ background: "rgba(16,122,70,0.08)", border: "1px solid rgba(16,122,70,0.2)" }}>
            <p className="text-sm font-bold" style={{ color: "#107A46" }}>
              Deal accepted — {latest ? `${latest.quantity?.toLocaleString("en")} ${latest.unit ?? ""} at ${money(latest.targetPriceMinor, latest.currency)}` : ""}
            </p>
          </div>
        )}
        {thread.status === "accepted" && (
          <Reviews key={thread.id} threadId={thread.id} history={reviews} buyer={manages(thread.buyerBusinessId)}
            supplier={manages(thread.sellerBusinessId)} reload={load} />
        )}
        {thread.status === "accepted" && reviews?.[0]?.action === "release" && (
          <Factory key={thread.id} threadId={thread.id} sellerId={thread.sellerBusinessId} state={factory} reload={load} />
        )}
        {thread.status === "declined" && (
          <div className="rounded-xl p-4 text-center" style={{ background: KEBU.errorBg, border: "1px solid rgba(139,30,30,0.15)" }}>
            <p className="text-sm font-bold" style={{ color: KEBU.errorText }}>This negotiation was declined.</p>
          </div>
        )}

        {thread.status === "open" && !myActingBusinessId && (
          <p className="text-sm" style={{ color: KEBU.muted }}>You are not a party to this negotiation.</p>
        )}

        {thread.status === "open" && myActingBusinessId && !myTurn && (
          <p className="text-sm text-center py-4" style={{ color: KEBU.muted }}>
            Waiting on {myActingBusinessId === thread.buyerBusinessId ? bizName(thread.seller) : bizName(thread.buyer)} to respond.
          </p>
        )}

        {thread.status === "open" && myActingBusinessId && myTurn && (
          <div className="rounded-2xl p-5 space-y-4" style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}>
            <p className="text-sm font-bold" style={{ color: KEBU.black }}>Your move</p>

            <div className="grid grid-cols-2 gap-3">
              <input
                className="px-3.5 py-2.5 text-sm rounded-xl outline-none"
                style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}
                type="number" min={1} placeholder="Quantity" value={quantity} onChange={(e) => setQuantity(e.target.value)}
              />
              <input
                className="px-3.5 py-2.5 text-sm rounded-xl outline-none"
                style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}
                placeholder="Unit" value={unit} onChange={(e) => setUnit(e.target.value)}
              />
            </div>
            <input
              className="w-full px-3.5 py-2.5 text-sm rounded-xl outline-none"
              style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}
              type="number" min={0} placeholder="Target price (XOF)" value={targetPrice} onChange={(e) => setTargetPrice(e.target.value)}
            />
            <textarea
              className="w-full px-3.5 py-2.5 text-sm rounded-xl outline-none min-h-20"
              style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}
              placeholder="Terms (required for a counter-offer)" value={terms} onChange={(e) => setTerms(e.target.value)}
            />
            <textarea
              className="w-full px-3.5 py-2.5 text-sm rounded-xl outline-none min-h-14"
              style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}
              placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)}
            />

            {formError && <p className="text-sm font-bold" style={{ color: KEBU.errorText }}>{formError}</p>}

            <div className="flex flex-wrap gap-2">
              <button
                type="button" disabled={acting} onClick={() => respond("counter")}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white disabled:opacity-50"
                style={{ background: KEBU.orange }}
              >
                Send counter-offer
              </button>
              <button
                type="button" disabled={acting} onClick={() => respond("accept")}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white disabled:opacity-50"
                style={{ background: "#107A46" }}
              >
                Accept
              </button>
              <button
                type="button" disabled={acting} onClick={() => respond("decline")}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold disabled:opacity-50"
                style={{ background: "transparent", color: KEBU.errorText, border: `1px solid ${KEBU.border}` }}
              >
                Decline
              </button>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
