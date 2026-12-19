"use client";

import { useEffect, useRef, useState } from "react";
import { KEBU } from "@/lib/kebu-brand";

/**
 * Receipt viewer for one order inside the Orders panel. The receipt itself is
 * rendered by the server (same page used for print, download and email), so
 * what the merchant sees is exactly what the customer gets.
 */
export function OrderReceiptDialog({
  projectId,
  orderId,
  orderNumber,
  customerEmail,
  onClose,
}: {
  projectId: string;
  orderId: string;
  orderNumber: string;
  customerEmail: string | null;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const base = `/api/projects/${encodeURIComponent(projectId)}/orders/${encodeURIComponent(orderId)}/receipt`;

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  async function resend() {
    setSending(true);
    setNotice(null);
    try {
      const res = await fetch(base, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: "{}" });
      const data = (await res.json().catch(() => ({}))) as { error?: string; to?: string };
      setNotice(res.ok ? { tone: "ok", text: `Receipt sent to ${data.to ?? customerEmail}.` } : { tone: "error", text: data.error ?? "Could not send the receipt." });
    } catch {
      setNotice({ tone: "error", text: "You're offline. Download the PDF and share it instead." });
    } finally {
      setSending(false);
    }
  }

  const button = "rounded-full px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider disabled:opacity-40";
  return (
    <dialog
      ref={dialog}
      aria-label={`Receipt for order ${orderNumber}`}
      onClose={onClose}
      onCancel={onClose}
      className="kebu-receipt-dialog m-auto w-[min(720px,calc(100vw-16px))] max-w-none rounded-2xl p-0 backdrop:bg-black/50"
      style={{ border: `1px solid ${KEBU.border}`, background: KEBU.cream }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3" style={{ borderColor: KEBU.border }}>
        <p className="text-sm font-bold">Receipt · {orderNumber}</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={button}
            style={{ border: `1px solid ${KEBU.border}`, background: "#fff" }}
            disabled={!loaded}
            onClick={() => frame.current?.contentWindow?.print()}
          >
            Print
          </button>
          <a className={button} style={{ border: `1px solid ${KEBU.border}`, background: "#fff" }} href={`${base}?format=pdf`} download={`receipt-${orderNumber.replace(/[^A-Za-z0-9_-]+/g, "-")}.pdf`}>
            Download PDF
          </a>
          <button
            type="button"
            className={button}
            style={{ background: KEBU.orange, color: "#fff" }}
            disabled={sending || !customerEmail}
            title={customerEmail ? `Email the receipt to ${customerEmail}` : "No customer email on this order"}
            onClick={() => void resend()}
          >
            {sending ? "Sending…" : "Resend"}
          </button>
          <button type="button" className={button} style={{ border: `1px solid ${KEBU.border}`, background: "#fff" }} onClick={() => dialog.current?.close()}>
            Close
          </button>
        </div>
      </div>
      {notice ? (
        <p role="status" className="px-4 pt-2 text-xs" style={{ color: notice.tone === "ok" ? "#065F46" : "#8B1E1E" }}>
          {notice.text}
        </p>
      ) : null}
      {!customerEmail ? (
        <p className="px-4 pt-2 text-[11px]" style={{ color: KEBU.muted }}>
          No email on this order — download the PDF to share it on WhatsApp.
        </p>
      ) : null}
      <iframe
        ref={frame}
        title={`Receipt ${orderNumber}`}
        src={base}
        onLoad={() => setLoaded(true)}
        className="block h-[min(70vh,760px)] w-full bg-white"
        style={{ border: 0, borderRadius: "0 0 16px 16px" }}
      />
    </dialog>
  );
}
