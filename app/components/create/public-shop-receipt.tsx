"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { ShopReceipt } from "@/lib/shop/receipt";

/** Real, signed-in customer receipt view — printable (window.print, honest: no fabricated PDF). */
export function PublicShopReceipt({
  subdomain,
  orderId,
  siteTitle,
}: {
  subdomain: string;
  orderId: string;
  siteTitle: string;
}) {
  const supabase = createClient();
  const [receipt, setReceipt] = useState<ShopReceipt | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (!user) {
          if (!cancelled) {
            setSignedIn(false);
            setLoading(false);
          }
          return;
        }
        const res = await fetch(
          `/api/public/sites/${encodeURIComponent(subdomain)}/orders/${encodeURIComponent(orderId)}/receipt`,
          { credentials: "include" },
        );
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setError(typeof data.error === "string" ? data.error : "Could not load receipt.");
          return;
        }
        setReceipt(data.receipt ?? null);
      } catch {
        if (!cancelled) setError("Network error.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [subdomain, orderId, supabase.auth]);

  return (
    <div className="mx-auto max-w-lg px-4 py-8 text-[#0a0a0a]">
      <style>{`@media print { .kebu-receipt-nav, .kebu-receipt-print-btn { display: none !important; } }`}</style>
      <p className="kebu-receipt-nav text-[10px] font-bold uppercase tracking-wider opacity-50">
        <Link href={`/sites/${subdomain}/account`} className="underline">
          ← {siteTitle} account
        </Link>
      </p>

      {loading ? (
        <p className="mt-6 text-sm opacity-60">Loading…</p>
      ) : !signedIn ? (
        <p className="mt-6 text-sm">
          Sign in to view this receipt.{" "}
          <Link href={`/sites/${subdomain}/account`} className="underline font-semibold">
            Sign in
          </Link>
        </p>
      ) : error ? (
        <p className="mt-6 text-sm" style={{ color: "#8B1E1E" }}>
          {error}
        </p>
      ) : receipt ? (
        <div className="mt-6 rounded-2xl border border-black/10 bg-white p-5 text-sm">
          <h1 className="text-xl font-bold">{receipt.businessName}</h1>
          <p className="mt-1 text-xs opacity-60">
            Receipt for order {receipt.orderNumber ?? receipt.orderId.slice(0, 8).toUpperCase()}
            {receipt.paidAt ? ` · paid ${new Date(receipt.paidAt).toLocaleString()}` : ""}
          </p>

          <table className="mt-4 w-full border-collapse text-sm">
            <tbody>
              {receipt.items.map((it, i) => (
                <tr key={i} className="border-t border-black/5">
                  <td className="py-1.5 pr-2 align-top">{it.quantity}×</td>
                  <td className="py-1.5 pr-2 align-top">
                    {it.productName}
                    {it.variantName ? <span className="opacity-60"> ({it.variantName})</span> : null}
                  </td>
                  <td className="py-1.5 text-right align-top whitespace-nowrap">{it.priceLabel}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="mt-3 space-y-1 border-t border-black/10 pt-3 text-xs">
            {receipt.discountCode ? (
              <p>
                Discount {receipt.discountCode} (−{receipt.discountPercent ?? 0}%)
              </p>
            ) : null}
            {receipt.giftCardAmountXof ? (
              <p>
                Gift card {receipt.giftCardCode}: −{receipt.giftCardAmountXof.toLocaleString("fr-FR")} {receipt.currencyLabel}
              </p>
            ) : null}
            {receipt.shippingAmountXof != null ? (
              <p>
                Shipping{receipt.shippingLabel ? ` (${receipt.shippingLabel})` : ""}:{" "}
                {receipt.shippingAmountXof.toLocaleString("fr-FR")} {receipt.currencyLabel}
              </p>
            ) : null}
            {receipt.totalXof != null ? (
              <p className="pt-1 text-sm font-bold">
                Total: {receipt.totalXof.toLocaleString("fr-FR")} {receipt.currencyLabel}
              </p>
            ) : null}
            {receipt.paymentProvider ? (
              <p className="opacity-60">
                Paid via {receipt.paymentProvider}
                {receipt.providerReference ? ` · ref ${receipt.providerReference}` : ""}
              </p>
            ) : null}
          </div>

          {receipt.deliveryAddress ? (
            <div className="mt-3 rounded-lg bg-neutral-50 p-3 text-xs">
              <p className="font-semibold">Delivered to</p>
              <p>
                {receipt.deliveryAddress.recipientName}
                {receipt.deliveryAddress.phone ? ` · ${receipt.deliveryAddress.phone}` : ""}
              </p>
              <p className="opacity-80">
                {[receipt.deliveryAddress.addressLine, receipt.deliveryAddress.city, receipt.deliveryAddress.countryCode]
                  .filter(Boolean)
                  .join(", ")}
              </p>
              {receipt.deliveryAddress.landmark ? <p className="opacity-70">Landmark: {receipt.deliveryAddress.landmark}</p> : null}
            </div>
          ) : null}

          <button
            type="button"
            onClick={() => window.print()}
            className="kebu-receipt-print-btn mt-5 rounded-full bg-black px-4 py-2 text-xs font-bold text-white"
          >
            Print / save as PDF
          </button>
        </div>
      ) : (
        <p className="mt-6 text-sm opacity-60">Receipt not found.</p>
      )}
    </div>
  );
}
