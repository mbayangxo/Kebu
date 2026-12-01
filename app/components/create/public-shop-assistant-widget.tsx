"use client";

import { useEffect, useRef, useState } from "react";
import type { SiteCommerce } from "@/lib/create/site-commerce";

type ChatTurn = { role: "visitor" | "assistant"; content: string; forwarded?: boolean };

function sessionKey(subdomain: string) {
  return `kebu:yande-widget-session:${subdomain}`;
}

function readOrCreateSessionId(subdomain: string): string {
  try {
    const existing = sessionStorage.getItem(sessionKey(subdomain));
    if (existing) return existing;
    const id = crypto.randomUUID();
    sessionStorage.setItem(sessionKey(subdomain), id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

/**
 * Yande customer-service widget on a live shop site. Visitors chat with the
 * same real yandeChat() gateway used across Kebu — an honest 503 surfaces if
 * no AI key is configured, never a canned fake reply. A message that looks
 * like it needs the owner (keyword match configured in Shop settings) is
 * forwarded for real to the owner's chosen channel on the server.
 */
export function PublicShopAssistantWidget({
  subdomain,
  commerce,
}: {
  subdomain: string;
  commerce: SiteCommerce;
}) {
  const [open, setOpen] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [askedContact, setAskedContact] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSessionId(readOrCreateSessionId(subdomain));
  }, [subdomain]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [turns, busy]);

  if (!commerce.assistantEnabled) return null;

  async function send(text: string) {
    if (!sessionId || busy || !text.trim()) return;
    setBusy(true);
    setError(null);
    const visitorTurn: ChatTurn = { role: "visitor", content: text.trim() };
    setTurns((prev) => [...prev, visitorTurn]);
    setDraft("");
    try {
      const res = await fetch(`/api/public/sites/${subdomain}/assistant`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId,
          message: text.trim(),
          visitorName: name.trim(),
          visitorContact: contact.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          res.status === 503
            ? "Yande isn't available on this shop right now. Try again later or use the contact details on the site."
            : typeof data.error === "string"
              ? data.error
              : "Could not reach Yande.",
        );
        return;
      }
      setTurns((prev) => [
        ...prev,
        { role: "assistant", content: String(data.reply ?? ""), forwarded: Boolean(data.forwarded) },
      ]);
    } catch {
      setError("Network error. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ position: "fixed", right: 16, bottom: 16, zIndex: 60 }}>
      {open ? (
        <div
          role="dialog"
          aria-label="Chat with Yande"
          style={{
            width: "min(360px, calc(100vw - 32px))",
            height: "min(520px, calc(100vh - 100px))",
            background: "#fff",
            borderRadius: 16,
            boxShadow: "0 12px 40px rgba(0,0,0,0.22)",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
            border: "1px solid rgba(0,0,0,0.08)",
          }}
        >
          <div
            style={{
              padding: "12px 14px",
              background: "#17130F",
              color: "#fff",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <div>
              <p style={{ fontWeight: 700, fontSize: 13, margin: 0 }}>Ask Yande</p>
              <p style={{ fontSize: 11, opacity: 0.75, margin: 0 }}>AI assistant for this shop</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close chat"
              style={{ background: "transparent", border: "none", color: "#fff", fontSize: 18, cursor: "pointer", lineHeight: 1 }}
            >
              ×
            </button>
          </div>

          <div ref={scrollRef} style={{ flex: 1, overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
            {turns.length === 0 ? (
              <p style={{ fontSize: 12.5, color: "#6B6256", margin: 0 }}>
                {commerce.assistantGreeting?.trim() ||
                  "Hi! Ask about products, sizing, delivery, or anything else — I'll do my best, and I'll let the owner know if you need them directly."}
              </p>
            ) : null}
            {turns.map((t, i) => (
              <div
                key={i}
                style={{
                  alignSelf: t.role === "visitor" ? "flex-end" : "flex-start",
                  maxWidth: "88%",
                  background: t.role === "visitor" ? "#FF5500" : "#F3EFE8",
                  color: t.role === "visitor" ? "#fff" : "#17130F",
                  borderRadius: 12,
                  padding: "8px 11px",
                  fontSize: 13,
                  lineHeight: 1.4,
                  whiteSpace: "pre-wrap",
                }}
              >
                {t.content}
                {t.forwarded ? (
                  <p style={{ margin: "4px 0 0", fontSize: 10.5, opacity: 0.75 }}>Sent to the shop owner.</p>
                ) : null}
              </div>
            ))}
            {busy ? <p style={{ fontSize: 12, color: "#9C938A", margin: 0 }}>Yande is typing…</p> : null}
            {error ? <p style={{ fontSize: 12, color: "#B3261E", margin: 0 }}>{error}</p> : null}
          </div>

          {!askedContact ? (
            <div style={{ padding: "8px 12px", borderTop: "1px solid #EEE9E1", display: "flex", gap: 6 }}>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name (optional)"
                style={{ flex: 1, fontSize: 12, padding: "6px 8px", borderRadius: 8, border: "1px solid #E3DCD1" }}
              />
              <input
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="Email or phone (optional)"
                style={{ flex: 1, fontSize: 12, padding: "6px 8px", borderRadius: 8, border: "1px solid #E3DCD1" }}
              />
              <button
                type="button"
                onClick={() => setAskedContact(true)}
                style={{ fontSize: 11, fontWeight: 700, color: "#6B6256", background: "transparent", border: "none", cursor: "pointer" }}
              >
                Skip
              </button>
            </div>
          ) : null}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send(draft);
            }}
            style={{ display: "flex", gap: 8, padding: 12, borderTop: "1px solid #EEE9E1" }}
          >
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Type a message…"
              disabled={busy}
              style={{ flex: 1, fontSize: 13, padding: "8px 10px", borderRadius: 10, border: "1px solid #E3DCD1" }}
            />
            <button
              type="submit"
              disabled={busy || !draft.trim()}
              style={{
                background: "#FF5500",
                color: "#fff",
                border: "none",
                borderRadius: 10,
                padding: "8px 14px",
                fontSize: 12,
                fontWeight: 700,
                cursor: busy ? "default" : "pointer",
                opacity: busy || !draft.trim() ? 0.6 : 1,
              }}
            >
              Send
            </button>
          </form>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Chat with Yande"
          style={{
            width: 56,
            height: 56,
            borderRadius: "50%",
            background: "#FF5500",
            color: "#fff",
            border: "none",
            boxShadow: "0 8px 24px rgba(0,0,0,0.25)",
            fontSize: 22,
            cursor: "pointer",
          }}
        >
          💬
        </button>
      )}
    </div>
  );
}
