"use client";

import { useState } from "react";

export function ProductStockAdjustment({ projectId, productId, onAdjusted }: {
  projectId: string;
  productId: string;
  onAdjusted: () => void;
}) {
  const [delta, setDelta] = useState("");
  const [receipt, setReceipt] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const units = Number(delta);

  async function adjust(event: React.FormEvent) {
    event.preventDefault();
    if (pending || !Number.isSafeInteger(units) || units === 0 || Math.abs(units) > 1_000_000) return;
    const requestId = receipt ?? crypto.randomUUID();
    setReceipt(requestId);
    setPending(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/products/${productId}/stock-adjustments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ delta: units, requestId }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        setMessage({ text: result?.error ?? "Could not adjust stock. Retry the same amount.", error: true });
        return;
      }
      setDelta("");
      setReceipt(null);
      setMessage({ text: "Stock adjustment applied.", error: false });
      onAdjusted();
    } catch {
      setMessage({ text: "Could not confirm the adjustment. Retry the same amount.", error: true });
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={(event) => void adjust(event)} className="space-y-2 rounded-xl border border-black/10 p-3">
      <label className="block text-sm font-semibold">
        Stock adjustment in units
        <input
          className="mt-1 block w-full rounded-lg border border-black/20 p-2 text-sm"
          type="number"
          step={1}
          min={-1_000_000}
          max={1_000_000}
          value={delta}
          disabled={pending}
          onChange={(event) => {
            setDelta(event.target.value);
            setReceipt(null);
            setMessage(null);
          }}
        />
      </label>
      <p className="text-xs opacity-75">Use a positive number to add stock or a negative number to remove it.</p>
      <button
        type="submit"
        disabled={pending || units === 0}
        className="rounded-full bg-black px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
      >
        {pending ? "Adjusting stock…" : "Apply stock adjustment"}
      </button>
      {message && <p role={message.error ? "alert" : "status"} className="text-sm">{message.text}</p>}
    </form>
  );
}
