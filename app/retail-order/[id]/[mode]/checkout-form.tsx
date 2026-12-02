"use client";

import { useActionState } from "react";

type MenuItem = { id: string; name: string; version: number; unit_cents: number };
type Quote = { id: string; subtotal_cents: number; tax_cents: number; total_cents: number };
type QuoteState = Quote | string | null;
type Settlement = { checkout_id: string; paid_cents: number; change_cents: number };
type SettleState = Settlement | string | null;
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const money = (cents: number) => dollars.format(cents / 100);

export function CheckoutForm({ menu, action, mode, confirmAction, kitchenHref }: {
  menu: MenuItem[];
  action: (state: QuoteState, form: FormData) => Promise<QuoteState>;
  mode: "register" | "kiosk";
  /** Only provided for register mode — cash settlement never reaches the kiosk route. */
  confirmAction?: (checkoutId: string, state: SettleState, form: FormData) => Promise<SettleState>;
  kitchenHref?: string;
}) {
  const [state, submit, pending] = useActionState(action, null);
  const checkoutId = state && typeof state !== "string" ? state.id : "";
  const [settled, confirm, confirming] = useActionState(
    confirmAction ? confirmAction.bind(null, checkoutId) : async (s: SettleState) => s,
    null,
  );

  if (state && typeof state !== "string") {
    if (settled && typeof settled !== "string") return <section className="space-y-4 rounded-xl border p-5" aria-label="Payment confirmed">
      <h2 className="text-xl font-semibold">Cash payment recorded</h2>
      <dl className="grid grid-cols-2 gap-2">
        <dt>Amount paid</dt><dd className="text-right">{money(settled.paid_cents)}</dd>
        <dt className="font-semibold">Change due</dt><dd className="text-right font-semibold">{money(settled.change_cents)}</dd>
      </dl>
      <p>This order is now in the kitchen queue.</p>
      {kitchenHref && <a href={kitchenHref} className="underline">Open kitchen queue</a>}
      <a href="" className="block underline">Start a new cart</a>
    </section>;

    return <section className="space-y-4 rounded-xl border p-5" aria-label="Checkout total">
      <h2 className="text-xl font-semibold">Order total</h2>
      <dl className="grid grid-cols-2 gap-2">
        <dt>Subtotal</dt><dd className="text-right">{money(state.subtotal_cents)}</dd>
        <dt>Tax</dt><dd className="text-right">{money(state.tax_cents)}</dd>
        <dt className="font-semibold">Total</dt><dd className="text-right font-semibold">{money(state.total_cents)}</dd>
      </dl>
      {mode === "register" && confirmAction ? <form action={confirm} className="space-y-3">
        {typeof settled === "string" && <p role="alert">{settled}</p>}
        <label className="grid gap-1">Cash received (USD)
          <input required name="tendered" type="number" min={(state.total_cents / 100).toFixed(2)} step="0.01"
            inputMode="decimal" className="rounded-lg border bg-transparent p-2" />
        </label>
        <button className="rounded-lg border px-5 py-3 font-semibold" disabled={confirming}>
          {confirming ? "Recording…" : "Confirm cash payment"}
        </button>
      </form> : <p>Payment is unavailable. This cart has been priced and has no payment or kitchen ticket.</p>}
      <a href="" className="block underline">Start a new cart</a>
    </section>;
  }

  return <form action={submit} className="space-y-4">
    {typeof state === "string" && <p role="alert">{state}</p>}
    <ul className="divide-y rounded-xl border px-4">
      {menu.map(item => <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
        <div><h2 className="font-semibold">{item.name}</h2><p>{money(item.unit_cents)}</p></div>
        <label className="flex items-center gap-2">Quantity
          <input aria-label={`Quantity for ${item.name}, revision ${item.version}`} className="w-24 rounded-lg border bg-transparent p-3" name={item.id} type="number" min="0" max="99" defaultValue="0" />
        </label>
      </li>)}
    </ul>
    <button className="rounded-lg border px-5 py-3 font-semibold" disabled={pending}>{pending ? "Calculating…" : "Review total"}</button>
  </form>;
}
