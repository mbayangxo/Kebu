"use client";

import { useState } from "react";
import Link from "next/link";

const labels = {
  awaiting_assignment: "Waiting for the supplier to assign a batch",
  planned: "Production planned",
  in_progress: "In production",
  held: "Quality hold · Completion paused",
  cancelled: "Batch cancelled · Waiting for a replacement",
  short_yield: "Production finished below the agreed quantity · Confirm the shortfall with the supplier",
  completed: "Production complete · Delivery has not been verified here",
};

export type FactoryState = {
  phase: keyof typeof labels;
  agreed?: number;
  scheduled?: number;
  produced?: number;
  unit?: string;
  options: { id: string; code: string; product: string; quantity?: number }[] | null;
};

export function Factory({ state, threadId, sellerId, reload }: {
  state: FactoryState | null; threadId: string; sellerId: string; reload: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function assign(batchId: string) {
    setError("");
    setBusy(true);
    try {
      const response = await fetch(`/api/b2b/rfq/${threadId}/factory`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ batchId }),
      });
      const result = await response.json();
      if (!response.ok || !result.assigned) throw new Error(result.error || "Refresh to verify the assignment.");
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Refresh to check production.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="my-4 space-y-3 rounded-2xl border border-stone-300 bg-white p-4 text-stone-950 sm:p-6">
      <h2 className="text-xl font-bold">Factory progress</h2>
      <p role="status">{state ? labels[state.phase] : "Factory progress unavailable. Refresh history to retry."}</p>
      {state?.agreed != null && state.scheduled != null && (
        <p>{state.scheduled} of {state.agreed} {state.unit} scheduled · {state.produced} produced · {state.agreed - state.scheduled} left to schedule</p>
      )}
      {state?.options && (
        <>
          <Link className="inline-block py-2 font-semibold underline" href={`/business/${sellerId}/manufacturing`}>Open manufacturing</Link>
          {state.options.length === 0 ? (
            <p>Plan an unassigned batch using the agreed unit and a quantity within the unscheduled balance. Refresh history when ready.</p>
          ) : (
            <form className="space-y-3" onSubmit={(event) => {
              event.preventDefault();
              void assign(String(new FormData(event.currentTarget).get("batchId")));
            }}>
              <label className="block">Choose a matching batch
                <select required name="batchId" className="mt-2 block w-full rounded-lg border p-3" defaultValue="">
                  <option value="" disabled>Select a batch</option>
                  {state.options.map((option) => <option key={option.id} value={option.id}>{option.code} · {option.product}{option.quantity != null ? ` · ${option.quantity} ${state.unit}` : ""}</option>)}
                </select>
              </label>
              <label className="block text-sm">
                <input type="checkbox" required /> I verified the product and approved version. This reserves the batch for this offer and shares progress with the buyer.
              </label>
              <button disabled={busy} className="rounded-lg bg-stone-900 px-4 py-3 font-semibold text-white disabled:opacity-50">
                {busy ? "Assigning…" : "Assign production"}
              </button>
            </form>
          )}
        </>
      )}
      {error && <p role="alert" className="text-red-800">{error}</p>}
    </section>
  );
}
