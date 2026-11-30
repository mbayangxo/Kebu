import { createHash, randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import Stripe from "stripe";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { retailPaymentConfig, retailPaymentSource } from "@/lib/yanmay/hosted-payment";
import { CheckoutForm } from "./checkout-form";

const contextSchema = z.object({ id: z.uuid(), mode: z.enum(["register", "kiosk"]) });
type Context = z.infer<typeof contextSchema>;
type MenuItem = { id: string; name: string; version: number; unit_cents: number };
export type CheckoutResult = { id: string; subtotal_cents: number; tax_cents: number; total_cents: number };

async function deviceFingerprint(id: string) {
  const token = (await cookies()).get(`retail-device-${id}`)?.value;
  return token ? createHash("sha256").update(token).digest("hex") : null;
}

async function quote(context: Context, requestId: string, _state: CheckoutResult | null | string, form: FormData) {
  "use server";
  const fingerprint = await deviceFingerprint(context.id);
  if (!fingerprint) return "This browser must be enrolled for this store.";
  const input = Object.fromEntries([...form].filter(([key, value]) => !key.startsWith("$ACTION_") && value !== "" && value !== "0")
    .map(([key, value]) => [key, Number(value)]));
  const cart = z.record(z.uuid(), z.number().int().min(1).max(99)).safeParse(input);
  if (!cart.success || !Object.keys(cart.data).length) return "Enter a quantity between 1 and 99 for at least one item.";
  const db = await createClient();
  const { data, error } = await db.rpc("retail_create_checkout", {
    tenant: context.id, fingerprint, mode: context.mode, request_id: requestId, quantities: cart.data,
  });
  return error ? "Could not price this cart. Check device access and item availability, then reload to start a new cart." : data as CheckoutResult;
}

async function paymentState(context: Context, checkout: string) {
  const fingerprint = await deviceFingerprint(context.id);
  if (!fingerprint) return null;
  const db = await createClient();
  const { data, error } = await db.rpc("retail_checkout_payment_state", {
    tenant: context.id, fingerprint, mode: context.mode, checkout,
  }).maybeSingle<{ total_cents: number; paid: boolean; can_start: boolean }>();
  return error ? null : data;
}

async function startPayment(context: Context, checkout: string) {
  "use server";
  const route = `/retail-order/${context.id}/${context.mode}`;
  const config = retailPaymentConfig(context.id);
  const order = await paymentState(context, checkout);
  if (!config || !order) redirect(route);
  const statusUrl = `${route}?checkout=${checkout}`;
  if (!order.can_start) redirect(statusUrl);

  let url: string | null = null;
  try {
    const stripe = new Stripe(config.key, { maxNetworkRetries: 2, timeout: 10_000 });
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
      client_reference_id: checkout,
      metadata: { source: retailPaymentSource, tenant: context.id },
      line_items: [{
        quantity: 1,
        price_data: {
          unit_amount: order.total_cents,
          currency: "usd",
          product_data: { name: "YANMAY retail order" },
        },
      }],
      success_url: `${config.origin}${statusUrl}`,
      cancel_url: `${config.origin}${statusUrl}&cancelled=1`,
    }, { idempotencyKey: `yanmay-retail-${checkout}` });
    url = session.url;
  } catch {
    redirect(`${statusUrl}&retry=1`);
  }
  redirect(url ?? statusUrl);
}

export default async function Page({ params, searchParams }: {
  params: Promise<{ id: string; mode: string }>;
  searchParams: Promise<{ checkout?: string; cancelled?: string; retry?: string }>;
}) {
  const parsed = contextSchema.safeParse(await params);
  if (!parsed.success) notFound();
  const context = parsed.data;
  const fingerprint = await deviceFingerprint(context.id);
  if (!fingerprint) notFound();
  const db = await createClient();
  const { data, error } = await db.rpc("retail_order_menu", { tenant: context.id, fingerprint, mode: context.mode });
  if (error?.code === "42501") notFound();
  const query = await searchParams;
  const checkout = z.uuid().safeParse(query.checkout);
  const paymentEnabled = Boolean(retailPaymentConfig(context.id));
  const order = paymentEnabled && checkout.success ? await paymentState(context, checkout.data) : null;
  const requestId = randomUUID();
  const menu = (data ?? []) as MenuItem[];

  return <main className="mx-auto max-w-4xl space-y-6 px-5 py-8">
    <h1 className="text-3xl font-semibold">{context.mode === "register" ? "Store register" : "Self-service menu"}</h1>
    {context.mode === "register" && <Link className="underline" href={`/business/${context.id}/retail`}>Retail locations</Link>}
    {order && checkout.success ? <section className="space-y-4 rounded-xl border p-5">
      <h2 className="text-xl font-semibold">Order {checkout.data.slice(0, 8)}</h2>
      <p role="status">{order.paid ? "Payment confirmed. The kitchen has your order." :
        query.retry === "1" ? "Could not open payment. You can retry this order." :
        query.cancelled === "1" ? "You left checkout. You can resume this order." :
        "Waiting for payment confirmation. Refresh to check your order."}</p>
      {!order.paid && order.can_start && (query.retry === "1" || query.cancelled === "1") &&
        <form action={startPayment.bind(null, context, checkout.data)}>
          <button className="rounded-lg border px-4 py-2">Resume test checkout</button>
        </form>}
      <Link className="underline" href={`/retail-order/${context.id}/${context.mode}`}>Start a new cart</Link>
    </section> : error ? <p role="alert">Could not load the store menu. Reload to try again.</p> :
      menu.length ? <CheckoutForm menu={menu} action={quote.bind(null, context, requestId)}
        pay={paymentEnabled ? startPayment.bind(null, context, requestId) : undefined} /> :
      <p>The store has no items available to order.</p>}
  </main>;
}
