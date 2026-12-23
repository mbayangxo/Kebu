"use client";

import { useRef, useState } from "react";

type Message = { role: "user" | "assistant"; content: string };

const MAX_MESSAGE = 4_000;
const BRAND = "#1a1a2e";
const ACCENT = "#ff6b35";

/**
 * The Yande Customer Agent widget, rendered on a published site only when
 * the merchant has turned it on (app/sites/[subdomain]/layout.tsx checks
 * the real flag server-side before mounting this at all). Deliberately
 * styled as a fixed overlay independent of the site's own theme, the same
 * way a third-party chat widget would be — it must stay legible over any
 * merchant theme, light or dark.
 */
export function YandeCustomerWidget({
  subdomain,
  businessTitle,
  offsetForOtherWidget = false,
}: {
  subdomain: string;
  businessTitle: string;
  /**
   * True when this site also has the pre-existing keyword-routing "Shop
   * Assistant" widget (app/components/create/public-shop-assistant-widget.tsx,
   * commerce.assistantEnabled) turned on — a genuinely different feature
   * (routes a visitor's message to a real mailbox, no AI involved), but one
   * that renders at the exact same fixed bottom-right position. Stack this
   * one above it instead of silently overlapping.
   */
  offsetForOtherWidget?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  async function send() {
    const message = draft.trim();
    if (!message || busy) return;
    if (message.length > MAX_MESSAGE) {
      setError("That message is too long.");
      return;
    }
    setBusy(true);
    setError(null);
    const history = messages;
    const next: Message[] = [...messages, { role: "user", content: message }];
    setMessages(next);
    setDraft("");
    try {
      const res = await fetch(`/api/sites/${subdomain}/yande-customer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, history }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "Couldn't send that message.");
      setMessages((current) => [...current, { role: "assistant", content: String(data.reply ?? "") }]);
      requestAnimationFrame(() => listRef.current?.scrollTo({ top: listRef.current.scrollHeight }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Couldn't send that message.");
      setMessages((current) => current.slice(0, -1)); // don't leave an unanswered user bubble stranded on screen
      setDraft(message);
    } finally {
      setBusy(false);
    }
  }

  const basePosition = offsetForOtherWidget ? 86 : 16;

  return (
    <div style={{ position: "fixed", bottom: basePosition, right: 16, zIndex: 2147483000, fontFamily: "system-ui, sans-serif" }}>
      {open && (
        <div
          role="dialog"
          aria-label={`Chat with ${businessTitle}`}
          style={{
            width: "min(360px, calc(100vw - 32px))",
            height: "min(480px, calc(100vh - 120px))",
            marginBottom: 12,
            borderRadius: 16,
            background: "#fff",
            color: "#1a1a1a",
            boxShadow: "0 12px 40px rgba(0,0,0,0.25)",
            display: "flex",
            flexDirection: "column",
            overflow: "hidden",
          }}
        >
          <div style={{ background: BRAND, color: "#fff", padding: "12px 16px", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <strong style={{ fontSize: 14 }}>{businessTitle}</strong>
            <button
              type="button"
              aria-label="Close chat"
              onClick={() => setOpen(false)}
              style={{ background: "transparent", border: "none", color: "#fff", fontSize: 18, cursor: "pointer", lineHeight: 1 }}
            >
              ×
            </button>
          </div>
          <div ref={listRef} style={{ flex: 1, overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
            {messages.length === 0 && (
              <p style={{ fontSize: 13, color: "#666" }}>
                Ask about products, shipping, returns or anything else on this site. I can only answer from what
                {" "}{businessTitle} has actually published here — I can&apos;t place orders, issue refunds, or see
                payment details.
              </p>
            )}
            {messages.map((m, i) => (
              <div
                key={i}
                style={{
                  alignSelf: m.role === "user" ? "flex-end" : "flex-start",
                  background: m.role === "user" ? ACCENT : "#f1f1f4",
                  color: m.role === "user" ? "#fff" : "#1a1a1a",
                  borderRadius: 12,
                  padding: "8px 12px",
                  maxWidth: "85%",
                  fontSize: 13,
                  whiteSpace: "pre-wrap",
                }}
              >
                {m.content}
              </div>
            ))}
            {busy && <div style={{ alignSelf: "flex-start", color: "#888", fontSize: 13 }}>…</div>}
          </div>
          {error && <p role="alert" style={{ color: "#c0392b", fontSize: 12, padding: "0 12px" }}>{error}</p>}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
            style={{ display: "flex", gap: 8, padding: 12, borderTop: "1px solid #eee" }}
          >
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Type a message…"
              maxLength={MAX_MESSAGE}
              disabled={busy}
              style={{ flex: 1, borderRadius: 999, border: "1px solid #ddd", padding: "8px 12px", fontSize: 13 }}
            />
            <button
              type="submit"
              disabled={busy || !draft.trim()}
              style={{ borderRadius: 999, border: "none", background: ACCENT, color: "#fff", padding: "0 16px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
            >
              Send
            </button>
          </form>
        </div>
      )}
      <button
        type="button"
        aria-label={open ? "Close chat" : `Chat with ${businessTitle}`}
        onClick={() => setOpen((v) => !v)}
        style={{
          width: 56,
          height: 56,
          borderRadius: "50%",
          border: "none",
          background: BRAND,
          color: "#fff",
          fontSize: 22,
          cursor: "pointer",
          boxShadow: "0 6px 20px rgba(0,0,0,0.3)",
          float: "right",
        }}
      >
        {open ? "×" : "💬"}
      </button>
    </div>
  );
}
