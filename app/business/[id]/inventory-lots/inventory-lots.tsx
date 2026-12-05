"use client";
import { useCallback, useEffect, useState } from "react";
import type { LotStockRow, RecallTraceRow } from "@/lib/business/inventory-lots";

type Option = { id: string; name: string };
type Capability = "none" | "requested" | "active" | "suspended" | "denied";
type Data = { capability: Capability; locations: Option[]; products: Option[]; lots: LotStockRow[] };

const field = "mt-1 block w-full rounded-md border border-[#d2cbd5] p-2 text-sm";
const card = "space-y-4 rounded-xl border border-[#ded7df] bg-white p-4 sm:p-6";
const button = "rounded-md bg-[#16142b] px-3 py-2 text-sm font-medium text-white disabled:opacity-50";

const CAPABILITY_MESSAGE: Record<Capability, string> = {
  none: "Inventory Lots is not available for this business yet. Food, manufacturing, agriculture and health businesses can ask an administrator to request it, then Kebu reviews and grants it — this is never self-service, given real food-safety compliance stakes.",
  requested: "A request for Inventory Lots is on file for this business and is waiting on Kebu review.",
  active: "",
  suspended: "Inventory Lots has been suspended for this business. Contact Kebu support if this is unexpected.",
  denied: "A request for Inventory Lots was reviewed and not granted for this business.",
};

function emptyReceive() {
  return {
    locationId: "",
    productId: "",
    lotCode: "",
    sourceType: "purchased" as "purchased" | "produced",
    supplierName: "",
    supplierLotCode: "",
    quantity: "",
    unit: "kg",
    unitCostCents: "",
    productionDate: "",
    expiresAt: "",
    producedFrom: [] as { sourceLotId: string; quantityConsumed: string; unitOfMeasure: string }[],
  };
}

export function InventoryLots({ id }: { id: string }) {
  const endpoint = `/api/businesses/${id}/inventory-lots`;
  const [data, setData] = useState<Data | null>(null);
  const [receive, setReceive] = useState(emptyReceive());
  const [movement, setMovement] = useState<{ lotId: string; movementType: "consumption" | "adjustment" | "write_off"; quantity: string; note: string } | null>(null);
  const [traceFor, setTraceFor] = useState<string | null>(null);
  const [trace, setTrace] = useState<RecallTraceRow[] | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [login, setLogin] = useState(false);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const res = await fetch(endpoint, { cache: "no-store", signal });
      if (res.status === 401) setLogin(true);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      if (!signal?.aborted) setData(body);
    },
    [endpoint],
  );
  useEffect(() => {
    const abort = new AbortController();
    void load(abort.signal).catch((e) => {
      if (!abort.signal.aborted) setNote(e.message || "Could not load Inventory Lots.");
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
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setBusy(false);
    }
  }

  async function openTrace(lotId: string) {
    setTraceFor(lotId);
    setTrace(null);
    try {
      const res = await fetch(`${endpoint}?trace=${lotId}`, { cache: "no-store" });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error);
      setTrace(body.trace);
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Could not load the recall trace.");
    }
  }

  if (!data)
    return (
      <div className={card}>
        <p role="status">{note || "Loading Inventory Lots…"}</p>
        {login && (
          <a className="underline" href={`/login?next=${encodeURIComponent(`/business/${id}/inventory-lots`)}`}>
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

  const unresolvedProducedFrom = receive.sourceType === "produced" && receive.producedFrom.some((l) => !l.sourceLotId || !l.quantityConsumed);

  return (
    <div className="space-y-6">
      {note && (
        <p role="status" className="rounded-lg bg-[#f2edf4] p-3 text-sm">
          {note}
        </p>
      )}

      <section className={card}>
        <div>
          <h2 className="text-xl font-semibold">Receive a lot</h2>
          <p className="text-sm">Purchased from a supplier, or produced from other lots already on hand.</p>
        </div>
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (unresolvedProducedFrom) return;
            void save(
              {
                type: "receive",
                lot: {
                  locationId: receive.locationId,
                  productId: receive.productId,
                  lotCode: receive.lotCode,
                  sourceType: receive.sourceType,
                  supplierName: receive.sourceType === "purchased" ? receive.supplierName : undefined,
                  supplierLotCode: receive.supplierLotCode || undefined,
                  quantity: Number(receive.quantity),
                  unit: receive.unit,
                  unitCostCents: receive.unitCostCents ? Math.round(Number(receive.unitCostCents) * 100) : undefined,
                  productionDate: receive.productionDate || undefined,
                  expiresAt: receive.expiresAt || undefined,
                  producedFrom:
                    receive.sourceType === "produced" && receive.producedFrom.length
                      ? receive.producedFrom.map((l) => ({ sourceLotId: l.sourceLotId, quantityConsumed: Number(l.quantityConsumed), unitOfMeasure: l.unitOfMeasure || receive.unit }))
                      : undefined,
                },
              },
              "Lot received.",
            ).then(() => setReceive(emptyReceive()));
          }}
        >
          <label>
            Location
            <select className={field} required value={receive.locationId} onChange={(e) => setReceive({ ...receive, locationId: e.target.value })}>
              <option value="">Select a location</option>
              {data.locations.map((l) => (
                <option value={l.id} key={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Product
            <select className={field} required value={receive.productId} onChange={(e) => setReceive({ ...receive, productId: e.target.value })}>
              <option value="">Select a product</option>
              {data.products.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Lot code
            <input className={field} required maxLength={60} placeholder="e.g. BLUEBERRY-2026-11" value={receive.lotCode} onChange={(e) => setReceive({ ...receive, lotCode: e.target.value })} />
          </label>
          <label>
            Source
            <select
              className={field}
              value={receive.sourceType}
              onChange={(e) => setReceive({ ...receive, sourceType: e.target.value as "purchased" | "produced", producedFrom: [] })}
            >
              <option value="purchased">Purchased from a supplier</option>
              <option value="produced">Produced from other lots</option>
            </select>
          </label>
          {receive.sourceType === "purchased" && (
            <>
              <label>
                Supplier name
                <input className={field} required maxLength={160} value={receive.supplierName} onChange={(e) => setReceive({ ...receive, supplierName: e.target.value })} />
              </label>
              <label>
                Supplier&apos;s own lot code (optional)
                <input className={field} maxLength={80} value={receive.supplierLotCode} onChange={(e) => setReceive({ ...receive, supplierLotCode: e.target.value })} />
              </label>
            </>
          )}
          <label>
            Quantity
            <input className={field} required type="number" min="0.001" step="0.001" value={receive.quantity} onChange={(e) => setReceive({ ...receive, quantity: e.target.value })} />
          </label>
          <label>
            Unit
            <input className={field} required maxLength={20} placeholder="kg, lb, units, L" value={receive.unit} onChange={(e) => setReceive({ ...receive, unit: e.target.value })} />
          </label>
          <label>
            Cost (optional)
            <input className={field} type="number" min="0" step="0.01" value={receive.unitCostCents} onChange={(e) => setReceive({ ...receive, unitCostCents: e.target.value })} />
          </label>
          <label>
            Expiration date (optional)
            <input className={field} type="date" value={receive.expiresAt} onChange={(e) => setReceive({ ...receive, expiresAt: e.target.value })} />
          </label>
          {receive.sourceType === "produced" && (
            <label>
              Production date
              <input className={field} type="date" value={receive.productionDate} onChange={(e) => setReceive({ ...receive, productionDate: e.target.value })} />
            </label>
          )}

          {receive.sourceType === "produced" && (
            <div className="sm:col-span-2 space-y-2 rounded-lg border border-dashed p-3">
              <p className="text-sm font-medium">Which lots were used to produce this one?</p>
              <p className="text-xs">
                Optional, but this is what makes a recall trace real — without it, Kebu has no record this lot came from any other lot.
              </p>
              {receive.producedFrom.map((line, index) => (
                <div className="flex flex-wrap items-end gap-2" key={index}>
                  <select
                    className={field}
                    value={line.sourceLotId}
                    onChange={(e) =>
                      setReceive({
                        ...receive,
                        producedFrom: receive.producedFrom.map((l, i) => (i === index ? { ...l, sourceLotId: e.target.value } : l)),
                      })
                    }
                  >
                    <option value="">Select a source lot</option>
                    {data.lots.map((l) => (
                      <option value={l.lot_id} key={l.lot_id}>
                        {l.lot_code} · {l.remaining_quantity} {l.unit_of_measure} left
                      </option>
                    ))}
                  </select>
                  <input
                    className={field}
                    type="number"
                    min="0.001"
                    step="0.001"
                    placeholder="Quantity consumed"
                    value={line.quantityConsumed}
                    onChange={(e) =>
                      setReceive({
                        ...receive,
                        producedFrom: receive.producedFrom.map((l, i) => (i === index ? { ...l, quantityConsumed: e.target.value } : l)),
                      })
                    }
                  />
                  <button type="button" className="p-2 text-sm underline" onClick={() => setReceive({ ...receive, producedFrom: receive.producedFrom.filter((_, i) => i !== index) })}>
                    Remove
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="rounded border px-3 py-2 text-sm"
                disabled={receive.producedFrom.length >= 20}
                onClick={() => setReceive({ ...receive, producedFrom: [...receive.producedFrom, { sourceLotId: "", quantityConsumed: "", unitOfMeasure: receive.unit }] })}
              >
                + Add source lot
              </button>
            </div>
          )}
          <button className={`${button} sm:col-span-2 justify-self-start`} disabled={busy || unresolvedProducedFrom}>
            Receive lot
          </button>
        </form>
      </section>

      <section className={card}>
        <h2 className="text-xl font-semibold">Current lot stock</h2>
        {!data.lots.length && <p className="text-sm">No lots received yet.</p>}
        {data.lots.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="border-b">
                  <th className="p-2">Lot</th>
                  <th className="p-2">Product</th>
                  <th className="p-2">Location</th>
                  <th className="p-2">Source</th>
                  <th className="p-2">Remaining</th>
                  <th className="p-2">Expires</th>
                  <th className="p-2" />
                </tr>
              </thead>
              <tbody>
                {data.lots.map((lot) => {
                  const soon = lot.expires_at && new Date(lot.expires_at).getTime() - Date.now() < 7 * 24 * 60 * 60 * 1000;
                  return (
                    <tr className="border-b align-top" key={lot.lot_id}>
                      <td className="p-2 font-medium">{lot.lot_code}</td>
                      <td className="p-2">{lot.product_name}</td>
                      <td className="p-2">{lot.location_name}</td>
                      <td className="p-2">{lot.source_type}</td>
                      <td className="p-2">
                        {lot.remaining_quantity} {lot.unit_of_measure}
                      </td>
                      <td className="p-2" style={soon ? { color: "#b42318", fontWeight: 600 } : undefined}>
                        {lot.expires_at ?? "—"}
                      </td>
                      <td className="space-y-1 p-2">
                        <button className="block underline" onClick={() => setMovement({ lotId: lot.lot_id, movementType: "consumption", quantity: "", note: "" })}>
                          Record movement
                        </button>
                        <button className="block underline" onClick={() => void openTrace(lot.lot_id)}>
                          Trace
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {movement && (
        <section className={card}>
          <h2 className="text-xl font-semibold">Record a movement</h2>
          <form
            className="grid gap-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!movement) return;
              void save(
                { type: "movement", movement: { lotId: movement.lotId, movementType: movement.movementType, quantity: Number(movement.quantity), note: movement.note || undefined } },
                "Movement recorded.",
              ).then(() => setMovement(null));
            }}
          >
            <label>
              Type
              <select className={field} value={movement.movementType} onChange={(e) => setMovement({ ...movement, movementType: e.target.value as typeof movement.movementType })}>
                <option value="consumption">Consumption (used directly)</option>
                <option value="write_off">Write off (spoiled / damaged)</option>
                <option value="adjustment">Stock-count adjustment</option>
              </select>
            </label>
            <label>
              Quantity {movement.movementType === "adjustment" ? "(use a negative number to reduce)" : ""}
              <input className={field} required type="number" step="0.001" value={movement.quantity} onChange={(e) => setMovement({ ...movement, quantity: e.target.value })} />
            </label>
            <label className="sm:col-span-2">
              Note
              <input className={field} maxLength={500} value={movement.note} onChange={(e) => setMovement({ ...movement, note: e.target.value })} />
            </label>
            <div className="flex gap-2 sm:col-span-2">
              <button className={button} disabled={busy}>
                Save movement
              </button>
              <button type="button" className="rounded-md border px-3 py-2 text-sm" onClick={() => setMovement(null)}>
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      {traceFor && (
        <section className={card}>
          <h2 className="text-xl font-semibold">Recall trace</h2>
          <p className="text-sm">
            This shows every other lot produced from the traced lot (including lots produced through a Manufacturing batch), how much of each is still on
            hand, and every real customer order that lot fulfilled.
          </p>
          {trace === null && <p role="status">Loading trace…</p>}
          {trace !== null && !trace.length && <p>Nothing traced — the lot itself was not found.</p>}
          {trace !== null && trace.length > 0 && (
            <ul className="space-y-2">
              {trace.map((row) => (
                <li key={row.lot_id} className="rounded-lg border p-2 text-sm" style={{ marginLeft: row.depth * 16 }}>
                  <div>
                    {row.depth === 0 ? "Traced lot: " : "→ produced into: "}
                    <strong>{row.lot_code}</strong> ({row.product_name}) at {row.location_name} — {row.remaining_quantity} {row.unit_of_measure} remaining
                  </div>
                  {row.affected_orders.length > 0 && (
                    <ul className="mt-1 ml-4 list-disc text-xs">
                      {row.affected_orders.map((o, i) => (
                        <li key={`${o.order_id}-${o.order_item_id ?? i}`}>
                          Order {o.order_number ?? o.order_id.slice(0, 8)} ({o.customer_name}, {o.status}) — {o.quantity_consumed} {o.unit_of_measure}
                        </li>
                      ))}
                    </ul>
                  )}
                  {row.affected_orders.length === 0 && <p className="mt-1 ml-4 text-xs">No customer orders recorded against this lot.</p>}
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="text-sm underline" onClick={() => setTraceFor(null)}>
            Close trace
          </button>
        </section>
      )}
    </div>
  );
}
