"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { KebuMark } from "@/app/components/kebu-mark";
import { KebuAuthHeaderCTA } from "@/app/components/kebu-auth-header-cta";
import { KEBU } from "@/lib/kebu-brand";

type BrowseProduct = { id: string; name: string; priceLabel: string; imageUrl: string | null };
type BrowseShop = {
  id: string;
  title: string;
  category: string | null;
  subdomain: string | null;
  sitePath: string | null;
  products: BrowseProduct[];
};

type QuickBuyState =
  | { status: "idle" }
  | { status: "open"; shop: BrowseShop; product: BrowseProduct }
  | { status: "busy"; shop: BrowseShop; product: BrowseProduct }
  | { status: "done"; message: string; redirectPath?: string; sitePath?: string | null; ok: boolean };

/** Browse every open, live Kebu Shop storefront — real published shops/products only. */
export default function ShopBrowsePage() {
  const [shops, setShops] = useState<BrowseShop[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [category, setCategory] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [quickBuy, setQuickBuy] = useState<QuickBuyState>({ status: "idle" });
  const [buyerName, setBuyerName] = useState("");
  const [buyerPhone, setBuyerPhone] = useState("");

  const load = useCallback(async (cat: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const qs = cat ? `?category=${encodeURIComponent(cat)}` : "";
      const res = await fetch(`/api/public/shop/browse${qs}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Could not load shops.");
        return;
      }
      setShops(Array.isArray(data.shops) ? data.shops : []);
      setCategories(Array.isArray(data.categories) ? data.categories : []);
    } catch {
      setError("Network error. Check your connection and retry.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(category);
  }, [category, load]);

  async function submitQuickBuy() {
    if (quickBuy.status !== "open") return;
    const { shop, product } = quickBuy;
    if (!buyerName.trim() || buyerPhone.trim().length < 8) {
      setQuickBuy({ status: "done", ok: false, message: "Enter your name and a phone number (8+ digits) to continue." });
      return;
    }
    setQuickBuy({ status: "busy", shop, product });
    try {
      const res = await fetch("/api/shop/quick-buy", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: product.id,
          quantity: 1,
          customerName: buyerName.trim(),
          customerPhone: buyerPhone.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        setQuickBuy({ status: "done", ok: false, message: "Sign in to pay with your JOKO wallet.", sitePath: shop.sitePath });
        return;
      }
      if (data.fallback || !res.ok) {
        setQuickBuy({
          status: "done",
          ok: false,
          message: data.message || data.error || "Could not quick-buy this item.",
          sitePath: data.sitePath ?? shop.sitePath,
        });
        return;
      }
      setQuickBuy({
        status: "done",
        ok: true,
        message: `Paid ${Number(data.paidCauris).toLocaleString("en-US")} Cauris from your JOKO wallet. Order ${data.orderNumber ?? ""} placed.`,
        redirectPath: data.redirectPath,
      });
    } catch {
      setQuickBuy({ status: "done", ok: false, message: "Network error. Try again.", sitePath: shop.sitePath });
    }
  }

  return (
    <div className="min-h-screen" style={{ background: KEBU.cream }}>
      <header className="flex items-center justify-between px-5 py-4 sm:px-8" style={{ borderBottom: `1px solid ${KEBU.border}` }}>
        <Link href="/" className="flex items-center gap-2">
          <KebuMark size={28} />
          <span className="font-bold text-sm" style={{ color: KEBU.black }}>Kebu Shop</span>
        </Link>
        <KebuAuthHeaderCTA />
      </header>

      <div className="mx-auto max-w-5xl px-5 py-8 sm:px-8">
        <p className="text-[10px] font-bold uppercase tracking-[0.2em]" style={{ color: KEBU.orange }}>
          Discover
        </p>
        <h1 className="text-3xl font-bold mt-1 mb-2" style={{ fontFamily: "var(--font-fraunces)", color: KEBU.black }}>
          Browse Kebu Shop merchants
        </h1>
        <p className="text-sm max-w-2xl mb-4" style={{ color: KEBU.muted }}>
          Real, live stores built on Kebu. Tap a product to quick-buy with your JOKO wallet, or open the
          store to browse and check out there directly.
        </p>

        <div className="flex flex-wrap items-center gap-4 mb-6">
          <Link
            href="/shop/sell"
            className="inline-flex items-center gap-1 text-xs font-bold underline"
            style={{ color: KEBU.orange }}
          >
            Want to sell here? Register your shop →
          </Link>
          <Link
            href="/store/onboard"
            className="inline-flex items-center gap-1 text-xs font-bold underline"
            style={{ color: KEBU.muted }}
          >
            Already run a store? Bring it onto Kebu POS →
          </Link>
        </div>

        {categories.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-6">
            <button
              type="button"
              onClick={() => setCategory(null)}
              className="rounded-full px-3 py-1.5 text-xs font-bold"
              style={{
                background: category === null ? KEBU.orange : "transparent",
                color: category === null ? KEBU.white : KEBU.muted,
                border: `1px solid ${category === null ? KEBU.orange : KEBU.border}`,
              }}
            >
              All categories
            </button>
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                className="rounded-full px-3 py-1.5 text-xs font-bold capitalize"
                style={{
                  background: category === c ? KEBU.orange : "transparent",
                  color: category === c ? KEBU.white : KEBU.muted,
                  border: `1px solid ${category === c ? KEBU.orange : KEBU.border}`,
                }}
              >
                {c}
              </button>
            ))}
          </div>
        )}

        {error && <p className="text-sm mb-4" style={{ color: "#8B1E1E" }}>{error}</p>}

        {loading ? (
          <p className="text-sm" style={{ color: KEBU.muted }}>Loading shops…</p>
        ) : shops.length === 0 ? (
          <p className="text-sm" style={{ color: KEBU.muted }}>
            No open shops {category ? `in "${category}"` : ""} yet. Check back soon.
          </p>
        ) : (
          <div className="space-y-8">
            {shops.map((shop) => (
              <section key={shop.id} className="rounded-2xl p-4" style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}>
                <div className="flex items-center justify-between gap-3 mb-3">
                  <div>
                    <p className="font-bold" style={{ color: KEBU.black }}>{shop.title}</p>
                    {shop.category && (
                      <p className="text-[10px] uppercase tracking-wider" style={{ color: KEBU.muted }}>{shop.category}</p>
                    )}
                  </div>
                  {shop.sitePath && (
                    <Link href={shop.sitePath} className="text-xs font-bold underline" style={{ color: KEBU.orange }}>
                      Visit store →
                    </Link>
                  )}
                </div>
                {shop.products.length === 0 ? (
                  <p className="text-xs" style={{ color: KEBU.muted }}>No products listed yet.</p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {shop.products.map((product) => (
                      <div key={product.id} className="rounded-xl p-2" style={{ border: `1px solid ${KEBU.border}` }}>
                        <div className="aspect-square rounded-lg mb-2 overflow-hidden" style={{ background: KEBU.cream }}>
                          {product.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element -- third-party merchant image URLs
                            <img src={product.imageUrl} alt={product.name} className="w-full h-full object-cover" />
                          ) : null}
                        </div>
                        <p className="text-xs font-semibold truncate" style={{ color: KEBU.black }}>{product.name}</p>
                        {product.priceLabel && (
                          <p className="text-[11px]" style={{ color: KEBU.muted }}>{product.priceLabel}</p>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setBuyerName("");
                            setBuyerPhone("");
                            setQuickBuy({ status: "open", shop, product });
                          }}
                          className="mt-2 w-full rounded-full px-2 py-1.5 text-[10px] font-bold text-white"
                          style={{ background: KEBU.orange }}
                        >
                          Quick buy · JOKO
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            ))}
          </div>
        )}
      </div>

      {quickBuy.status !== "idle" && (
        <div
          role="dialog"
          aria-modal="true"
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 80, padding: 16 }}
        >
          <div className="rounded-2xl p-5 w-full max-w-sm" style={{ background: KEBU.white }}>
            {quickBuy.status === "done" ? (
              <>
                <p className="text-sm font-bold mb-2" style={{ color: quickBuy.ok ? KEBU.black : "#8B1E1E" }}>
                  {quickBuy.ok ? "Order placed" : "Couldn't quick-buy"}
                </p>
                <p className="text-sm mb-4" style={{ color: KEBU.muted }}>{quickBuy.message}</p>
                <div className="flex gap-2">
                  {quickBuy.ok && quickBuy.redirectPath ? (
                    <Link href={quickBuy.redirectPath} className="rounded-full px-4 py-2 text-xs font-bold text-white" style={{ background: KEBU.orange }}>
                      View order
                    </Link>
                  ) : quickBuy.sitePath ? (
                    <Link href={quickBuy.sitePath} className="rounded-full px-4 py-2 text-xs font-bold text-white" style={{ background: KEBU.orange }}>
                      Continue on store checkout
                    </Link>
                  ) : null}
                  <button type="button" onClick={() => setQuickBuy({ status: "idle" })} className="rounded-full border px-4 py-2 text-xs font-bold">
                    Close
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm font-bold mb-1" style={{ color: KEBU.black }}>
                  Quick buy — {quickBuy.product.name}
                </p>
                <p className="text-xs mb-3" style={{ color: KEBU.muted }}>
                  Paid instantly from your JOKO wallet balance, if you have enough. Otherwise we'll send you to the store's normal checkout.
                </p>
                <label className="block text-[10px] font-bold uppercase tracking-wider mb-3">
                  Name
                  <input
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    className="mt-1 block w-full rounded-lg border px-2 py-1.5 text-sm normal-case tracking-normal"
                  />
                </label>
                <label className="block text-[10px] font-bold uppercase tracking-wider mb-4">
                  Phone
                  <input
                    value={buyerPhone}
                    onChange={(e) => setBuyerPhone(e.target.value)}
                    className="mt-1 block w-full rounded-lg border px-2 py-1.5 text-sm normal-case tracking-normal"
                  />
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={quickBuy.status === "busy"}
                    onClick={() => void submitQuickBuy()}
                    className="rounded-full px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                    style={{ background: KEBU.orange }}
                  >
                    {quickBuy.status === "busy" ? "Paying…" : "Pay with JOKO wallet"}
                  </button>
                  <button type="button" onClick={() => setQuickBuy({ status: "idle" })} className="rounded-full border px-4 py-2 text-xs font-bold">
                    Cancel
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
