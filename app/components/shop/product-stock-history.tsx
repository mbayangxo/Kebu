"use client";

import { useEffect, useState } from "react";

type StockMovement = {
  id: string;
  previous_tracking: boolean;
  current_tracking: boolean;
  previous_quantity: number | null;
  current_quantity: number | null;
  recorded_at: string;
};

function formatQuantity(tracked: boolean, quantity: number | null): string {
  if (!tracked) return "Not tracked";
  if (quantity === null) return "Quantity unknown";
  return quantity === 1 ? "1 unit" : `${quantity.toLocaleString()} units`;
}

export function ProductStockHistory({ projectId, productId }: { projectId: string; productId: string }) {
  const [open, setOpen] = useState(false);
  const [movements, setMovements] = useState<StockMovement[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const request = new AbortController();
    fetch(`/api/projects/${projectId}/products/${productId}/stock-history`, { signal: request.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load stock history.");
        const result = await response.json() as { movements: StockMovement[] };
        if (!request.signal.aborted) {
          setMovements(result.movements);
          setError(null);
        }
      })
      .catch(() => {
        if (!request.signal.aborted) setError("Could not load stock history. Reopen to retry.");
      });
    return () => request.abort();
  }, [open, projectId, productId]);

  return (
    <section aria-label="Stock history" className="rounded-xl border border-black/10 p-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          if (!open) {
            setMovements(null);
            setError(null);
          }
          setOpen(!open);
        }}
        className="text-sm font-semibold underline"
      >
        {open ? "Close stock history" : "Show stock history"}
      </button>
      {open && (
        <div className="mt-3 space-y-2 text-sm">
          {error ? <p role="alert">{error}</p> : movements === null ? (
            <p role="status">Loading stock history…</p>
          ) : movements.length ? (
            <ul aria-label="Recent stock changes" className="space-y-2">
              {movements.map((movement) => (
                <li key={movement.id} className="border-b border-black/10 pb-2">
                  <p>From {formatQuantity(movement.previous_tracking, movement.previous_quantity)} to {formatQuantity(movement.current_tracking, movement.current_quantity)}</p>
                  <time dateTime={movement.recorded_at} className="text-xs opacity-75">
                    {new Date(movement.recorded_at).toLocaleString()}
                  </time>
                </li>
              ))}
            </ul>
          ) : <p>No stock changes recorded yet.</p>}
        </div>
      )}
    </section>
  );
}
