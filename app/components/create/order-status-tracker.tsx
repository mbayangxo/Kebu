"use client";

import { useEffect, useRef, useState } from "react";
import { orderTypeLabel, type ShopOrderType } from "@/lib/create/site-commerce";
import { PREP_STEPS } from "@/lib/shop/prep-progress";
import type { PrepStatus } from "@/lib/shop/order-type";

type StatusResponse = {
  orderId: string;
  orderNumber: string | null;
  status: string;
  orderType: ShopOrderType | null;
  tableNumber: string | null;
  prepStatus: PrepStatus | null;
  prepUpdatedAt: string | null;
};

/**
 * Live-ish order status for a just-placed digital order (pickup / delivery /
 * dine-in) — polls the guest-safe status endpoint every few seconds, the
 * same short-interval-polling idiom this codebase already uses for other
 * "watch an in-progress thing finish" UI (see generation-workbench.tsx),
 * rather than inventing a new realtime mechanism. Stops polling once the
 * order reaches "completed" or is cancelled.
 */
export function OrderStatusTracker({ subdomain, orderId }: { subdomain: string; orderId: string }) {
  const [data, setData] = useState<StatusResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      if (inFlight.current) return;
      inFlight.current = true;
      try {
        const res = await fetch(
          `/api/public/sites/${encodeURIComponent(subdomain)}/orders/${encodeURIComponent(orderId)}/status`,
          { cache: "no-store" },
        );
        const body = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setError(typeof body.error === "string" ? body.error : "Could not load order status.");
          return;
        }
        setError(null);
        setData(body as StatusResponse);
      } catch {
        if (!cancelled) setError("Could not check order status.");
      } finally {
        inFlight.current = false;
      }
    };
    void tick();
    const active = !data || (data.prepStatus !== "completed" && data.status !== "cancelled");
    if (!active) return;
    const timer = window.setInterval(() => void tick(), 4000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
    // Re-arm the interval decision once we learn the order reached a terminal state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subdomain, orderId, data?.prepStatus, data?.status]);

  if (!data?.orderType || !data.prepStatus) return null;

  const currentIndex = PREP_STEPS.findIndex((step) => step.status === data.prepStatus);

  return (
    <section aria-label="Order status" className="mt-3 rounded-lg border border-black/10 bg-white p-3 text-xs">
      <p className="font-semibold">
        {orderTypeLabel(data.orderType)}
        {data.tableNumber ? ` · Table ${data.tableNumber}` : ""}
      </p>
      {data.status === "cancelled" ? (
        <p className="mt-1 opacity-70">This order was cancelled.</p>
      ) : (
        <ol className="mt-2 grid grid-cols-4 gap-1" aria-label="Preparation progress">
          {PREP_STEPS.map((step, i) => (
            <li
              key={step.status}
              aria-current={step.status === data.prepStatus ? "step" : undefined}
              className={`rounded px-1 py-1 text-center text-[10px] font-semibold ${
                i <= currentIndex ? "bg-emerald-100 text-emerald-800" : "bg-black/5 opacity-50"
              }`}
            >
              {step.label}
            </li>
          ))}
        </ol>
      )}
      {error ? <p className="mt-2 opacity-60">{error}</p> : null}
    </section>
  );
}
