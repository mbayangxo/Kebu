"use client";

import { listQueuedSales, removeSale, updateSale } from "@/lib/pos/offline-db";
import type { PosCheckoutResponse, PosQueuedSale } from "@/lib/pos/types";

export type SyncOutcome = {
  attemptId: string;
  status: "synced" | "rejected" | "retry";
  message?: string;
};

/** POST one queued sale to the real checkout API. Never throws — network failure is reported as "retry". */
async function sendSale(businessId: string, sale: PosQueuedSale): Promise<SyncOutcome> {
  try {
    const res = await fetch(`/api/pos/${businessId}/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        attemptId: sale.attemptId,
        items: sale.items,
        paymentMethod: sale.paymentMethod,
        customerName: sale.customerName,
        customerPhone: sale.customerPhone,
      }),
    });
    const data = (await res.json().catch(() => null)) as PosCheckoutResponse | null;
    if (res.ok && data?.ok) {
      await removeSale(sale.attemptId);
      return { attemptId: sale.attemptId, status: "synced" };
    }
    if (data && !data.ok && !data.retryable) {
      // Rejected for good (e.g. stock no longer available) — stays queued
      // with the error recorded so the cashier can see and clear it, rather
      // than retrying forever against a cart that will never succeed.
      await updateSale(sale.attemptId, { lastError: data.error, attempts: sale.attempts + 1 });
      return { attemptId: sale.attemptId, status: "rejected", message: data.error };
    }
    await updateSale(sale.attemptId, {
      lastError: data && !data.ok ? data.error : `Server error (${res.status}).`,
      attempts: sale.attempts + 1,
    });
    return { attemptId: sale.attemptId, status: "retry", message: data && !data.ok ? data.error : undefined };
  } catch {
    await updateSale(sale.attemptId, { lastError: "No connection.", attempts: sale.attempts + 1 }).catch(() => {});
    return { attemptId: sale.attemptId, status: "retry" };
  }
}

let flushing = false;

/**
 * Flush every queued sale, in order, one at a time (sequential — avoids
 * racing two queued sales against the same stock at once). Safe to call
 * repeatedly (e.g. on every 'online' event and a periodic timer); a flush
 * already in progress is skipped rather than run twice.
 */
export async function flushQueue(businessId: string): Promise<SyncOutcome[]> {
  if (flushing) return [];
  flushing = true;
  try {
    const queued = await listQueuedSales();
    const outcomes: SyncOutcome[] = [];
    for (const sale of queued) {
      const outcome = await sendSale(businessId, sale);
      outcomes.push(outcome);
      if (outcome.status === "retry") break; // connection is down again — stop, try the rest next time
    }
    return outcomes;
  } finally {
    flushing = false;
  }
}
