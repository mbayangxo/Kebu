"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { registerPosOfflineCache } from "@/lib/pos/register-sw";
import { cacheCatalogSnapshot, enqueueSale, listQueuedSales, readCatalogSnapshot, removeSale } from "@/lib/pos/offline-db";
import { flushQueue } from "@/lib/pos/sync";
import type { PosCartItem, PosCatalogProduct, PosCheckoutResponse, PosPaymentMethod, PosQueuedSale } from "@/lib/pos/types";

type CatalogSnapshot = { products: PosCatalogProduct[] };

function newAttemptId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  // Fallback for environments without crypto.randomUUID (still a real v4-shaped id).
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

function money(xof: number | null): string {
  if (xof == null) return "—";
  return `${xof.toLocaleString("fr-FR")} XOF`;
}

export function PosApp({ businessId }: { businessId: string }) {
  const [catalog, setCatalog] = useState<PosCatalogProduct[]>([]);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogSource, setCatalogSource] = useState<"live" | "cached" | null>(null);
  const [cart, setCart] = useState<Record<string, number>>({});
  // Always starts "true" (matches what the server renders, since `navigator`
  // does not exist during SSR) — the effect below corrects it to the
  // browser's real state right after mount, which is the standard way to
  // sync React state with a browser API unavailable during SSR without a
  // hydration mismatch.
  const [online, setOnline] = useState(true);
  const [queued, setQueued] = useState<PosQueuedSale[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [checkingOut, setCheckingOut] = useState(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const inFlight = useRef(false);

  const refreshQueue = useCallback(async () => {
    try {
      setQueued(await listQueuedSales());
    } catch {
      /* IndexedDB unavailable — queue display stays empty, sales still attempt direct checkout */
    }
  }, []);

  const loadCatalog = useCallback(async () => {
    try {
      const res = await fetch(`/api/pos/${businessId}/catalog`, { cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? "Could not load the catalog.");
      }
      const data = (await res.json()) as CatalogSnapshot;
      setCatalog(data.products);
      setCatalogSource("live");
      setCatalogError(null);
      void cacheCatalogSnapshot(businessId, data);
    } catch (err) {
      const cached = readCatalogSnapshot<CatalogSnapshot>(businessId);
      if (cached) {
        setCatalog(cached.snapshot.products);
        setCatalogSource("cached");
        setCatalogError(null);
      } else {
        setCatalogError(err instanceof Error ? err.message : "Could not load the catalog.");
      }
    }
  }, [businessId]);

  const runSync = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSyncing(true);
    try {
      const outcomes = await flushQueue(businessId);
      const synced = outcomes.filter((o) => o.status === "synced").length;
      if (synced > 0) setNotice(`Synced ${synced} queued sale${synced === 1 ? "" : "s"}.`);
      await refreshQueue();
    } finally {
      setSyncing(false);
      inFlight.current = false;
    }
  }, [businessId, refreshQueue]);

  useEffect(() => {
    registerPosOfflineCache();
    setOnline(navigator.onLine);
    void loadCatalog();
    void refreshQueue();

    const onOnline = () => {
      setOnline(true);
      void runSync();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    const interval = window.setInterval(() => {
      if (navigator.onLine) void runSync();
    }, 30_000);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.clearInterval(interval);
    };
  }, [businessId, loadCatalog, refreshQueue, runSync]);

  const catalogById = useMemo(() => new Map(catalog.map((p) => [p.id, p])), [catalog]);

  const cartLines = useMemo(
    () =>
      Object.entries(cart)
        .filter(([, qty]) => qty > 0)
        .map(([productId, qty]) => ({ product: catalogById.get(productId), qty }))
        .filter((l): l is { product: PosCatalogProduct; qty: number } => Boolean(l.product)),
    [cart, catalogById],
  );

  const displayTotalXof = useMemo(() => {
    if (cartLines.some((l) => l.product.priceXof == null)) return null;
    return cartLines.reduce((sum, l) => sum + (l.product.priceXof ?? 0) * l.qty, 0);
  }, [cartLines]);

  function addToCart(productId: string) {
    setCart((prev) => ({ ...prev, [productId]: (prev[productId] ?? 0) + 1 }));
  }
  function setQty(productId: string, qty: number) {
    setCart((prev) => ({ ...prev, [productId]: Math.max(0, Math.min(50, qty)) }));
  }
  function clearCart() {
    setCart({});
    setCustomerName("");
    setCustomerPhone("");
  }

  async function checkout(paymentMethod: PosPaymentMethod) {
    if (!cartLines.length || checkingOut) return;
    setCheckingOut(true);
    setNotice(null);
    const attemptId = newAttemptId();
    const items: PosCartItem[] = cartLines.map((l) => ({ productId: l.product.id, variantId: null, quantity: l.qty }));
    const sale: PosQueuedSale = {
      attemptId,
      businessId,
      items,
      paymentMethod,
      customerName,
      customerPhone,
      displayTotalXof,
      queuedAt: new Date().toISOString(),
      attempts: 0,
      lastError: null,
    };

    if (!navigator.onLine) {
      // Real offline queueing — no network call attempted, no fake "paid"
      // state. Only cash can be queued: JOKO needs a live hosted checkout
      // session, so the UI below disables it while offline.
      try {
        await enqueueSale(sale);
        setNotice("Offline — sale queued. It will sync automatically once this device reconnects.");
        clearCart();
        await refreshQueue();
      } catch {
        setNotice("Could not queue this sale offline — this browser's storage may be full or blocked.");
      }
      setCheckingOut(false);
      return;
    }

    try {
      const res = await fetch(`/api/pos/${businessId}/checkout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attemptId, items, paymentMethod, customerName, customerPhone }),
      });
      const data = (await res.json().catch(() => null)) as PosCheckoutResponse | null;
      if (res.ok && data?.ok) {
        if (data.paymentMethod === "joko" && data.paymentUrl) {
          setNotice(`Sale ${data.orderNumber} saved — show the customer this JOKO payment link/QR: ${data.paymentUrl}`);
        } else {
          setNotice(`Sale ${data.orderNumber} complete — ${money(data.amountXof)} paid by ${data.paymentMethod}.`);
        }
        clearCart();
      } else if (data && !data.ok && !data.retryable) {
        setNotice(`Could not complete this sale: ${data.error}`);
      } else {
        // Request reached the network layer but failed server-side in a
        // retryable way — queue it exactly like an offline sale so it still
        // syncs rather than being silently lost.
        await enqueueSale(sale);
        setNotice("Connection trouble — sale queued and will retry automatically.");
        clearCart();
        await refreshQueue();
      }
    } catch {
      await enqueueSale(sale).catch(() => {});
      setNotice("Connection lost mid-sale — queued. It will sync automatically once back online.");
      clearCart();
      await refreshQueue();
    } finally {
      setCheckingOut(false);
    }
  }

  async function discardQueued(attemptId: string) {
    await removeSale(attemptId);
    await refreshQueue();
  }

  return (
    <main className="mx-auto max-w-5xl space-y-5 px-4 py-6" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Kebu POS</h1>
        <div className="flex items-center gap-2 text-sm">
          <span
            className={`rounded-full px-3 py-1 font-medium ${online ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-900"}`}
            role="status"
          >
            {online ? "Online" : "Offline"}
          </span>
          {queued.length > 0 && (
            <button
              type="button"
              onClick={() => void runSync()}
              disabled={!online || syncing}
              className="rounded-full border px-3 py-1 font-medium disabled:opacity-50"
            >
              {syncing ? "Syncing…" : `${queued.length} queued — sync now`}
            </button>
          )}
        </div>
      </header>

      {notice && (
        <p role="status" className="rounded-lg border bg-stone-50 p-3 text-sm dark:bg-stone-900">
          {notice}
        </p>
      )}
      {catalogError && <p role="alert" className="rounded-lg border border-red-300 p-3 text-sm text-red-700">{catalogError}</p>}
      {catalogSource === "cached" && (
        <p role="status" className="text-sm text-amber-800">
          Showing a cached catalog from your last visit online — prices and stock may be out of date.
        </p>
      )}

      <section aria-labelledby="pos-catalog-title" className="grid gap-4 sm:grid-cols-[2fr,1fr]">
        <div>
          <h2 id="pos-catalog-title" className="mb-2 text-lg font-semibold">
            Products
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {catalog.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => addToCart(p.id)}
                className="flex min-h-24 flex-col items-start justify-between rounded-xl border p-3 text-left active:scale-[0.98]"
              >
                <span className="font-medium">{p.name}</span>
                <span className="text-sm text-stone-600 dark:text-stone-400">
                  {p.priceXof != null ? money(p.priceXof) : p.priceLabel || "No price set"}
                </span>
                {p.trackStock && <span className="text-xs text-stone-500">{p.stockQty ?? 0} in stock</span>}
              </button>
            ))}
            {!catalog.length && !catalogError && <p className="text-sm text-stone-500">No active products in this Shop yet.</p>}
          </div>
        </div>

        <div className="space-y-3 rounded-xl border p-3">
          <h2 className="text-lg font-semibold">Cart</h2>
          {!cartLines.length && <p className="text-sm text-stone-500">Tap a product to add it.</p>}
          <ul className="divide-y">
            {cartLines.map((l) => (
              <li key={l.product.id} className="flex items-center justify-between gap-2 py-2">
                <span className="text-sm">{l.product.name}</span>
                <span className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label={`Fewer ${l.product.name}`}
                    onClick={() => setQty(l.product.id, l.qty - 1)}
                    className="h-8 w-8 rounded-full border"
                  >
                    −
                  </button>
                  <span className="w-6 text-center">{l.qty}</span>
                  <button
                    type="button"
                    aria-label={`More ${l.product.name}`}
                    onClick={() => setQty(l.product.id, l.qty + 1)}
                    className="h-8 w-8 rounded-full border"
                  >
                    +
                  </button>
                </span>
              </li>
            ))}
          </ul>
          <p className="text-right text-lg font-semibold">Total: {money(displayTotalXof)}</p>

          <div className="grid gap-2">
            <label className="grid gap-1 text-sm">
              Customer name (optional)
              <input
                className="rounded-lg border bg-transparent p-2"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                maxLength={80}
              />
            </label>
            <label className="grid gap-1 text-sm">
              Customer phone (optional)
              <input
                className="rounded-lg border bg-transparent p-2"
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                maxLength={24}
              />
            </label>
          </div>

          <div className="grid gap-2">
            <button
              type="button"
              disabled={!cartLines.length || checkingOut}
              onClick={() => void checkout("cash")}
              className="rounded-lg bg-stone-950 px-4 py-3 font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-stone-950"
            >
              {checkingOut ? "Processing…" : "Charge cash"}
            </button>
            <button
              type="button"
              disabled={!cartLines.length || checkingOut || !online}
              onClick={() => void checkout("joko")}
              className="rounded-lg border px-4 py-3 font-semibold disabled:opacity-50"
              title={online ? undefined : "JOKO needs a connection — only cash sales can be queued offline."}
            >
              Pay with JOKO (customer's phone)
            </button>
            {cartLines.length > 0 && (
              <button type="button" onClick={clearCart} className="text-sm text-stone-500 underline">
                Clear cart
              </button>
            )}
          </div>
        </div>
      </section>

      {queued.length > 0 && (
        <section aria-labelledby="pos-queue-title" className="rounded-xl border p-3">
          <h2 id="pos-queue-title" className="mb-2 text-lg font-semibold">
            Queued sales ({queued.length})
          </h2>
          <ul className="divide-y">
            {queued.map((sale) => (
              <li key={sale.attemptId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span>
                  {sale.items.reduce((n, i) => n + i.quantity, 0)} item(s) · {sale.paymentMethod} · {money(sale.displayTotalXof)} ·{" "}
                  {new Date(sale.queuedAt).toLocaleString()}
                  {sale.lastError ? ` · ${sale.lastError}` : ""}
                </span>
                <button type="button" onClick={() => void discardQueued(sale.attemptId)} className="rounded-lg border px-3 py-1">
                  Discard
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
