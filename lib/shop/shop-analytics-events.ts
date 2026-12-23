/**
 * Fire a shop/commerce analytics event from the public storefront.
 *
 * These are browser-side intent signals only — directional, not authoritative.
 * In particular "order_submitted" fires the moment the browser sees its order
 * POST succeed, before any redirect to a payment provider and before any
 * webhook confirms money moved. It must never be read as "paid" or "purchase" —
 * that truth lives only in shop_orders.payment_status / shop_payment_ledger_events,
 * written by the webhook-verified complete_shop_payment path. See
 * lib/shop/commerce-insights.ts's header comment for the full funnel taxonomy.
 */
export function trackShopEvent(
  subdomain: string,
  eventType: "product_view" | "add_to_cart" | "checkout_start" | "order_submitted",
  meta?: Record<string, unknown>,
) {
  if (!subdomain || typeof window === "undefined") return;
  const payload = JSON.stringify({
    subdomain,
    eventType,
    path: window.location.pathname,
    device:
      window.innerWidth < 640 ? "mobile" : window.innerWidth < 1024 ? "tablet" : "desktop",
    meta: {
      ...(meta ?? {}),
      referrer: typeof document !== "undefined" ? document.referrer || undefined : undefined,
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    },
  });
  if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
    navigator.sendBeacon("/api/sites/analytics", new Blob([payload], { type: "application/json" }));
    return;
  }
  void fetch("/api/sites/analytics", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: payload,
    keepalive: true,
  }).catch(() => {});
}
