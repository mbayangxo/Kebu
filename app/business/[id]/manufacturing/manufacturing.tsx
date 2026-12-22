"use client";
import { useCallback, useEffect, useState } from "react";
import type {
  BatchRow,
  EligibleOrderLine,
  OrderLotConsumptionRow,
  RecipeOption,
} from "@/lib/business/manufacturing";
import type { LotStockRow } from "@/lib/business/inventory-lots";

type Option = { id: string; name: string };
type Capability = "none" | "requested" | "active" | "suspended" | "denied";
type Data = {
  capability: Capability;
  inventoryLotsActive: boolean;
  locations: Option[];
  recipes: RecipeOption[];
  batches: BatchRow[];
  eligibleOrders: EligibleOrderLine[];
  orderConsumption: OrderLotConsumptionRow[];
};

const field = "mt-1 block w-full rounded-md border border-[#d2cbd5] p-2 text-sm";
const card = "space-y-4 rounded-xl border border-[#ded7df] bg-white p-4 sm:p-6";
const button = "rounded-md bg-[#16142b] px-3 py-2 text-sm font-medium text-white disabled:opacity-50";

const CAPABILITY_MESSAGE: Record<Capability, string> = {
  none: "Manufacturing is not available for this business yet. Food, manufacturing, agriculture and health businesses can ask an administrator to request it, then Kebu reviews and grants it — this is never self-service, given real food-safety and traceability stakes.",
  requested: "A request for Manufacturing is on file for this business and is waiting on Kebu review.",
  active: "",
  suspended: "Manufacturing has been suspended for this business. Contact Kebu support if this is unexpected.",
  denied: "A request for Manufacturing was reviewed and not granted for this business.",
};

function emptyBatch() {
  return { locationId: "", recipeVersionId: "", batchCode: "", plannedQuantity: "", unit: "units", packagingCostCents: "" };
}

function orderLineKey(l: { order_id: string; order_item_id: string | null }) {
  return `${l.order_id}:${l.order_item_id ?? ""}`;
}

function held(batch: BatchRow) {
  return batch.reviews.at(-1)?.decision === "hold";
}

export function Manufacturing({ id }: { id: string }) {
  const endpoint = `/api/businesses/${id}/manufacturing`;
  const lotsEndpoint = `/api/businesses/${id}/inventory-lots`;
  const [data, setData] = useState<Data | null>(null);
  const [lots, setLots] = useState<LotStockRow[] | null>(null);
  const [batch, setBatch] = useState(emptyBatch());
  const [consumeFor, setConsumeFor] = useState<string | null>(null);
  const [consume, setConsume] = useState({ inputLotId: "", quantity: "", note: "" });
  const [completeFor, setCompleteFor] = useState<string | null>(null);
  const [complete, setComplete] = useState({ actualYieldQuantity: "", outputLotCode: "", packagingCostCents: "", expiresAt: "" });
  const [assign, setAssign] = useState({ lineKey: "", lotId: "", quantity: "" });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [login, setLogin] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const [res, lotsRes] = await Promise.all([
        fetch(endpoint, { cache: "no-store", signal }),
        fetch(lotsEndpoint, { cache: "no-store", signal }),
      ]);
      if (res.status === 401) setLogin(true);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      if (!signal?.aborted) setData(body);
      const lotsBody = await lotsRes.json().catch(() => null);
      if (!signal?.aborted && lotsRes.ok) setLots(lotsBody.lots ?? []);
    },
    [endpoint, lotsEndpoint],
  );
  useEffect(() => {
    const abort = new AbortController();
    void load(abort.signal).catch((e) => {
      if (!abort.signal.aborted) setNote(e.message || "Could not load Manufacturing.");
    });
    return () => abort.abort();
  }, [load]);

  async function save(body: object, success: string) {
    setBusy(true);
    setNote("");
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error((await res.json()).error);
      setNote(success);
      try {
        await load();
      } catch {
        setNote(`${success} Reload to see updated records.`);
      }
      return true;
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Could not save.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  if (!data)
    return (
      <div className={card}>
        <p role="status">{note || "Loading Manufacturing…"}</p>
        {login && (
          <a className="underline" href={`/login?next=${encodeURIComponent(`/business/${id}/manufacturing`)}`}>
            Sign in
          </a>
        )}
      </div>
    );

  if (data.capability !== "active")
    return (
      <div className={card}>
        <p>{CAPABILITY_MESSAGE[data.capability]}</p>
      </div>
    );

  return (
    <div className="space-y-6">
      {note && (
        <p role="status" className="rounded-lg bg-[#f2edf4] p-3 text-sm">
          {note}
        </p>
      )}

      {!data.inventoryLotsActive && (
        <p className="rounded-lg border border-[#e3b341] bg-[#fdf6e3] p-3 text-sm">
          Manufacturing also needs the Inventory Lots capability to be active for this business — ask an administrator to request it. Batches can be
          planned here, but starting, consuming, and completing one will fail until it is granted.
        </p>
      )}

      <section className={card}>
        <div>
          <h2 className="text-xl font-semibold">Plan a production batch</h2>
          <p className="text-sm">Pick a published recipe version. A recipe with any Product Gate–blocked ingredient cannot be planned.</p>
        </div>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save(
              {
                type: "create_batch",
                batch: {
                  locationId: batch.locationId,
                  recipeVersionId: batch.recipeVersionId,
                  batchCode: batch.batchCode,
                  plannedQuantity: Number(batch.plannedQuantity),
                  unit: batch.unit,
                  packagingCostCents: batch.packagingCostCents ? Math.round(Number(batch.packagingCostCents) * 100) : undefined,
                },
              },
              "Batch planned.",
            ).then((ok) => ok && setBatch(emptyBatch()));
          }}
        >
          <label>
            Location
            <select className={field} required value={batch.locationId} onChange={(e) => setBatch({ ...batch, locationId: e.target.value })}>
              <option value="">Select a location</option>
              {data.locations.map((l) => (
                <option value={l.id} key={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Recipe
            <select className={field} required value={batch.recipeVersionId} onChange={(e) => setBatch({ ...batch, recipeVersionId: e.target.value })}>
              <option value="">Select a recipe</option>
              {data.recipes.map((r) => (
                <option value={r.recipe_version_id} key={r.recipe_version_id} disabled={r.gate_blocked}>
                  {r.product_name} · v{r.version} {r.gate_blocked ? "(Product Gate blocked)" : ""}
                </option>
              ))}
            </select>
          </label>
          <label>
            Batch code
            <input className={field} required maxLength={60} placeholder="e.g. JAM-BATCH-2026-12" value={batch.batchCode} onChange={(e) => setBatch({ ...batch, batchCode: e.target.value })} />
          </label>
          <label>
            Planned yield
            <input className={field} required type="number" min="0.001" step="0.001" value={batch.plannedQuantity} onChange={(e) => setBatch({ ...batch, plannedQuantity: e.target.value })} />
          </label>
          <label>
            Unit
            <input className={field} required maxLength={20} placeholder="jars, units, kg" value={batch.unit} onChange={(e) => setBatch({ ...batch, unit: e.target.value })} />
          </label>
          <label>
            Estimated packaging cost (optional)
            <input className={field} type="number" min="0" step="0.01" value={batch.packagingCostCents} onChange={(e) => setBatch({ ...batch, packagingCostCents: e.target.value })} />
          </label>
          <button className={`${button} sm:col-span-2 justify-self-start`} disabled={busy}>
            Plan batch
          </button>
        </form>
      </section>

      <section className={card}>
        <h2 className="text-xl font-semibold">Production batches</h2>
        {!data.batches.length && <p className="text-sm">No batches yet.</p>}
        {data.batches.map((b) => (
          <div key={b.id} className="space-y-3 rounded-lg border p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <p className="font-medium">
                  {b.batch_code} — {b.product_name} v{b.recipe_version}
                </p>
                <p className="text-xs">
                  {b.location_name} · planned {b.planned_quantity} {b.unit_of_measure}
                  {b.actual_yield_quantity != null ? ` · actual yield ${b.actual_yield_quantity} ${b.unit_of_measure}` : ""}
                  {b.packaging_cost_cents != null ? ` · packaging $${(b.packaging_cost_cents / 100).toFixed(2)}` : ""}
                  {b.output_lot_code ? ` · output lot ${b.output_lot_code}` : ""}
                </p>
              </div>
              <span className="rounded-full bg-[#f2edf4] px-3 py-1 text-xs font-semibold uppercase">{b.status.replace("_", " ")}</span>
            </div>

            {held(b) && (
              <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-950">
                Quality hold · Completion blocked. {b.reviews.at(-1)?.reason}
              </p>
            )}
            {b.reviews.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer font-medium">Quality history ({b.reviews.length})</summary>
                <ol className="space-y-2 pt-2">
                  {b.reviews.map((review, index) => (
                    <li key={index} className="wrap-anywhere">
                      <strong>{review.decision === "hold" ? "Held" : "Released"}</strong>
                      {" · "}{new Date(review.at).toLocaleString()} · {review.reason}
                      <div className="text-xs">Reviewer {review.reviewer}</div>
                    </li>
                  ))}
                </ol>
              </details>
            )}
            {b.status === "in_progress" && (
              <details key={b.reviews.length} open={held(b)} className="text-sm">
                <summary className="cursor-pointer font-medium">{held(b) ? "Review hold" : "Place a quality hold"}</summary>
                <form className="mt-2 space-y-2" onSubmit={(event) => {
                  event.preventDefault();
                  const reason = String(new FormData(event.currentTarget).get("reason")).trim();
                  if (reason.length < 5) return setNote("Enter a reason of at least five characters.");
                  void save({
                    type: "review_batch", batchId: b.id, revision: b.reviews.length,
                    decision: held(b) ? "release" : "hold", reason,
                  }, held(b) ? "Quality hold released." : "Batch held for review.");
                }}>
                  <label>
                    {held(b) ? "What was corrected and verified?" : "Why should completion be blocked?"}
                    <textarea className={field} name="reason" required minLength={5} maxLength={500} />
                  </label>
                  <button className={button} disabled={busy}>{held(b) ? "Release hold" : "Hold batch"}</button>
                </form>
              </details>
            )}
            {b.consumption.length > 0 && (
              <ul className="text-xs">
                {b.consumption.map((c) => (
                  <li key={c.input_lot_id}>
                    Consumed {c.quantity_consumed} {c.unit_of_measure} from lot {c.lot_code}
                  </li>
                ))}
              </ul>
            )}

            <div className="flex flex-wrap gap-2 text-sm">
              {b.status === "planned" && (
                <>
                  <button className="underline" disabled={busy} onClick={() => void save({ type: "start_batch", batchId: b.id }, "Batch started.")}>
                    Start
                  </button>
                  <button className="underline" disabled={busy} onClick={() => void save({ type: "cancel_batch", batchId: b.id }, "Batch cancelled.")}>
                    Cancel
                  </button>
                </>
              )}
              {b.status === "in_progress" && (
                <>
                  <button className="underline" onClick={() => setConsumeFor(b.id)}>
                    Record ingredient consumption
                  </button>
                  <button className="underline" disabled={busy || held(b)} onClick={() => setCompleteFor(b.id)}>
                    Complete batch
                  </button>
                  {b.consumption.length === 0 && (
                    <button className="underline" disabled={busy} onClick={() => void save({ type: "cancel_batch", batchId: b.id }, "Batch cancelled.")}>
                      Cancel
                    </button>
                  )}
                </>
              )}
            </div>

            {consumeFor === b.id && (
              <form
                className="grid gap-2 rounded border border-dashed p-3 sm:grid-cols-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void save(
                    {
                      type: "record_consumption",
                      consumption: { batchId: b.id, inputLotId: consume.inputLotId, quantity: Number(consume.quantity), note: consume.note || undefined },
                    },
                    "Consumption recorded.",
                  ).then((ok) => {
                    if (ok) {
                      setConsume({ inputLotId: "", quantity: "", note: "" });
                      setConsumeFor(null);
                    }
                  });
                }}
              >
                <label className="sm:col-span-2">
                  Input lot
                  <select className={field} required value={consume.inputLotId} onChange={(e) => setConsume({ ...consume, inputLotId: e.target.value })}>
                    <option value="">Select a lot on hand</option>
                    {(lots ?? []).map((l) => (
                      <option value={l.lot_id} key={l.lot_id}>
                        {l.lot_code} · {l.product_name} · {l.remaining_quantity} {l.unit_of_measure} left
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Quantity consumed
                  <input className={field} required type="number" min="0.001" step="0.001" value={consume.quantity} onChange={(e) => setConsume({ ...consume, quantity: e.target.value })} />
                </label>
                <label>
                  Note (optional)
                  <input className={field} maxLength={500} value={consume.note} onChange={(e) => setConsume({ ...consume, note: e.target.value })} />
                </label>
                <div className="flex gap-2 sm:col-span-2">
                  <button className={button} disabled={busy}>
                    Save consumption
                  </button>
                  <button type="button" className="rounded-md border px-3 py-2 text-sm" onClick={() => setConsumeFor(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {completeFor === b.id && !held(b) && b.status === "in_progress" && (
              <form
                className="grid gap-2 rounded border border-dashed p-3 sm:grid-cols-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void save(
                    {
                      type: "complete_batch",
                      completion: {
                        batchId: b.id,
                        actualYieldQuantity: Number(complete.actualYieldQuantity),
                        outputLotCode: complete.outputLotCode,
                        packagingCostCents: complete.packagingCostCents ? Math.round(Number(complete.packagingCostCents) * 100) : undefined,
                        expiresAt: complete.expiresAt || undefined,
                      },
                    },
                    "Batch completed — output lot created.",
                  ).then((ok) => {
                    if (ok) {
                      setComplete({ actualYieldQuantity: "", outputLotCode: "", packagingCostCents: "", expiresAt: "" });
                      setCompleteFor(null);
                    }
                  });
                }}
              >
                <label>
                  Actual yield
                  <input
                    className={field}
                    required
                    type="number"
                    min="0.001"
                    step="0.001"
                    value={complete.actualYieldQuantity}
                    onChange={(e) => setComplete({ ...complete, actualYieldQuantity: e.target.value })}
                  />
                </label>
                <label>
                  Output lot code
                  <input className={field} required maxLength={60} value={complete.outputLotCode} onChange={(e) => setComplete({ ...complete, outputLotCode: e.target.value })} />
                </label>
                <label>
                  Actual packaging cost (optional)
                  <input
                    className={field}
                    type="number"
                    min="0"
                    step="0.01"
                    value={complete.packagingCostCents}
                    onChange={(e) => setComplete({ ...complete, packagingCostCents: e.target.value })}
                  />
                </label>
                <label>
                  Output expiration (optional)
                  <input className={field} type="date" value={complete.expiresAt} onChange={(e) => setComplete({ ...complete, expiresAt: e.target.value })} />
                </label>
                <div className="flex gap-2 sm:col-span-2">
                  <button className={button} disabled={busy}>
                    Complete batch
                  </button>
                  <button type="button" className="rounded-md border px-3 py-2 text-sm" onClick={() => setCompleteFor(null)}>
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        ))}
      </section>

      <section className={card}>
        <div>
          <h2 className="text-xl font-semibold">Assign a packaged lot to an order</h2>
          <p className="text-sm">
            This is a manual staff action, not automated — Kebu does not guess which lot fulfilled an order. Pick the order line and the specific lot it
            was fulfilled from.
          </p>
        </div>
        {!data.eligibleOrders.length && <p className="text-sm">No open orders for this business&apos;s shop right now.</p>}
        {data.eligibleOrders.length > 0 && (
          <form
            className="grid gap-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              const line = data.eligibleOrders.find((l) => orderLineKey(l) === assign.lineKey);
              if (!line) return;
              void save(
                {
                  type: "assign_order_lot",
                  assignment: { orderId: line.order_id, orderItemId: line.order_item_id, lotId: assign.lotId, quantity: Number(assign.quantity) },
                },
                "Lot assigned to order.",
              ).then((ok) => ok && setAssign({ lineKey: "", lotId: "", quantity: "" }));
            }}
          >
            <label className="sm:col-span-2">
              Order line
              <select className={field} required value={assign.lineKey} onChange={(e) => setAssign({ ...assign, lineKey: e.target.value })}>
                <option value="">Select an order line</option>
                {data.eligibleOrders.map((l) => (
                  <option value={orderLineKey(l)} key={orderLineKey(l)}>
                    {l.order_number ?? l.order_id.slice(0, 8)} — {l.customer_name} — {l.product_name} ×{l.quantity} (assigned {l.already_assigned})
                  </option>
                ))}
              </select>
            </label>
            <label>
              Lot
              <select className={field} required value={assign.lotId} onChange={(e) => setAssign({ ...assign, lotId: e.target.value })}>
                <option value="">Select a lot on hand</option>
                {(lots ?? []).map((l) => (
                  <option value={l.lot_id} key={l.lot_id}>
                    {l.lot_code} · {l.product_name} · {l.remaining_quantity} {l.unit_of_measure} left
                  </option>
                ))}
              </select>
            </label>
            <label>
              Quantity
              <input className={field} required type="number" min="0.001" step="0.001" value={assign.quantity} onChange={(e) => setAssign({ ...assign, quantity: e.target.value })} />
            </label>
            <button className={`${button} sm:col-span-2 justify-self-start`} disabled={busy}>
              Assign lot to order
            </button>
          </form>
        )}

        {data.orderConsumption.length > 0 && (
          <div>
            <h3 className="text-sm font-semibold">Recorded order fulfillment from lots</h3>
            <ul className="mt-1 text-xs">
              {data.orderConsumption.map((c) => (
                <li key={c.id}>
                  Order {c.order_number ?? c.order_id.slice(0, 8)} — {c.quantity_consumed} {c.unit_of_measure} from lot {c.lot_code}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
