"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { AppShell } from "@/app/components/app-shell";
import { KEBU } from "@/lib/kebu-brand";
import { STORE_ONBOARDING_CATEGORIES as CATEGORIES, STORE_ONBOARDING_REGIONS_SN as REGIONS } from "@/lib/business/store-onboarding-constants";

type ProductRow = { name: string; priceXof: string; stockQty: string };
const emptyRow = (): ProductRow => ({ name: "", priceXof: "", stockQty: "" });

type Result = {
  ok: true;
  business: { id: string; publicKebuId: string };
  project: { id: string; subdomain: string };
  productsAdded: number;
  productsFailed: { name: string; error: string }[];
  published: boolean;
  publishError: string | null;
  shopOpened: boolean;
  shopOpenError: string | null;
  posAdminUrl: string;
  storeUrl: string;
  browseUrl: string;
};

/**
 * Register to sell on the Kebu Shop Marketplace — no website required.
 * Same real engine as /store/onboard (lib/business/store-onboarding.ts,
 * via the same /api/store-onboarding route): a real Kebu ID, a real
 * minimal one-page storefront, real products, published, and Shop opened
 * so it appears on /shop/browse for every eligible buyer immediately. The
 * only thing this page changes is who it's for and how it's framed — a
 * seller with no physical store and no interest (yet) in a full custom
 * site, not someone bringing an existing register onto Kebu POS.
 */
export default function ShopSellPage() {
  const router = useRouter();
  const formId = useId();
  const [storeName, setStoreName] = useState("");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("retail");
  const [region, setRegion] = useState("");
  const [businessEmail, setBusinessEmail] = useState("");
  const [businessPhone, setBusinessPhone] = useState("");
  const [founderName, setFounderName] = useState("");
  const [products, setProducts] = useState<ProductRow[]>([emptyRow(), emptyRow(), emptyRow()]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const idempotencyKeyRef = useRef<string | null>(null);
  function getIdempotencyKey() {
    if (!idempotencyKeyRef.current) {
      idempotencyKeyRef.current =
        typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `shop-sell-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }
    return idempotencyKeyRef.current;
  }

  function updateRow(i: number, patch: Partial<ProductRow>) {
    setProducts((prev) => prev.map((row, idx) => (idx === i ? { ...row, ...patch } : row)));
  }
  function addRow() {
    setProducts((prev) => (prev.length >= 40 ? prev : [...prev, emptyRow()]));
  }
  function removeRow(i: number) {
    setProducts((prev) => prev.filter((_, idx) => idx !== i));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    const filledProducts = products
      .map((p) => ({
        name: p.name.trim(),
        priceXof: p.priceXof.trim() ? Number(p.priceXof) : null,
        stockQty: p.stockQty.trim() ? Number(p.stockQty) : null,
      }))
      .filter((p) => p.name.length > 0);

    if (!storeName.trim()) return setError("Enter your shop's name.");
    if (!region) return setError("Choose where you're selling from.");
    if (!businessEmail.trim() || !businessPhone.trim()) return setError("Enter an email and phone/WhatsApp number buyers (and Kebu) can reach you on.");
    if (!founderName.trim()) return setError("Enter your name — you'll be the founder on this Kebu ID.");
    if (!filledProducts.length) return setError("Add at least one real product you want to sell.");
    if (filledProducts.some((p) => p.priceXof != null && !Number.isFinite(p.priceXof))) {
      return setError("Prices must be numbers (XOF), or left blank.");
    }
    if (filledProducts.some((p) => p.stockQty != null && !Number.isFinite(p.stockQty))) {
      return setError("Stock counts must be numbers, or left blank.");
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/store-onboarding", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json", "Idempotency-Key": getIdempotencyKey() },
        body: JSON.stringify({
          storeName: storeName.trim(),
          category,
          countryCode: "SN",
          region,
          businessEmail: businessEmail.trim(),
          businessPhone: businessPhone.trim(),
          founderName: founderName.trim(),
          products: filledProducts,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.replace("/login?next=/shop/sell");
        return;
      }
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Could not register your shop. Try again.");
        return;
      }
      setResult(data as Result);
    } catch {
      setError("Network error. Check your connection and retry.");
    } finally {
      setSubmitting(false);
    }
  }

  if (result) {
    return (
      <AppShell title="You're selling on Kebu Shop">
        <main className="max-w-xl mx-auto px-5 py-10">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] mb-3" style={{ color: KEBU.orange }}>
            Registered
          </p>
          <h1 className="text-3xl font-bold mb-4" style={{ fontFamily: "var(--font-fraunces)" }}>
            {storeName} is on Kebu Shop
          </h1>

          <ul className="space-y-2 mb-6 text-sm" style={{ color: KEBU.muted }}>
            <li>✓ Kebu ID created — {result.business.publicKebuId}</li>
            <li>
              {result.productsAdded} product{result.productsAdded === 1 ? "" : "s"} added to your catalog
              {result.productsFailed.length > 0 ? ` (${result.productsFailed.length} could not be added — see below)` : ""}
            </li>
            <li>{result.published ? "✓ Your minimal storefront page is live" : `Not published yet: ${result.publishError}`}</li>
            <li>{result.shopOpened ? "✓ Listed on Kebu Shop Marketplace (/shop/browse)" : `Not listed yet: ${result.shopOpenError}`}</li>
          </ul>

          {result.productsFailed.length > 0 && (
            <div role="alert" className="mb-6 rounded-xl px-4 py-3 text-sm" style={{ background: "#FFF1F0", color: "#8B1E1E" }}>
              <p className="font-semibold mb-1">Could not add:</p>
              <ul className="list-disc pl-4">
                {result.productsFailed.map((p, i) => (
                  <li key={i}>{p.name}: {p.error}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="space-y-3">
            <Link href={result.browseUrl} className="block rounded-full px-5 py-3 text-center text-sm font-bold text-white" style={{ background: KEBU.orange }}>
              See your shop on Kebu Shop browse
            </Link>
            <Link href={result.storeUrl} className="block rounded-full border px-5 py-3 text-center text-sm font-bold">
              View your storefront page
            </Link>
            <Link href={`/create/${result.project.id}`} className="block rounded-full border px-5 py-3 text-center text-sm font-bold">
              Want more than one page? Open it in Kebu Builder →
            </Link>
            <Link href={result.posAdminUrl} className="block text-center text-xs font-semibold underline" style={{ color: KEBU.muted }}>
              Also selling in person? Enable Kebu POS to ring up sales here →
            </Link>
          </div>
        </main>
      </AppShell>
    );
  }

  return (
    <AppShell title="Register to sell on Kebu Shop">
      <main className="max-w-xl mx-auto px-5 py-10">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] mb-3" style={{ color: KEBU.orange }}>
          Kebu Shop Marketplace
        </p>
        <h1 className="text-3xl font-bold mb-2" style={{ fontFamily: "var(--font-fraunces)" }}>
          Register to sell on Kebu Shop
        </h1>
        <p className="text-sm mb-6" style={{ color: KEBU.muted, lineHeight: 1.7 }}>
          List your products on the shared Kebu Shop Marketplace without building a full website first.
          A few minutes gets you a real Kebu ID, your first products, and a minimal storefront page that
          appears for buyers on <Link href="/shop/browse" className="underline">Kebu Shop browse</Link> right
          away. You can turn it into a full custom site with Kebu Builder any time — this isn't a dead end.
        </p>

        <Link href="/store/onboard" className="inline-flex items-center gap-1 mb-6 text-xs font-bold underline" style={{ color: KEBU.orange }}>
          Already selling in person with a register? Bring your store onto Kebu POS instead →
        </Link>

        <form id={formId} onSubmit={onSubmit} className="space-y-5 rounded-2xl p-5 sm:p-6" style={{ background: "#fff", border: "1px solid #DDE0F0" }}>
          <label className="block text-xs font-semibold uppercase tracking-wider">
            Shop name
            <input
              required
              maxLength={160}
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              className="mt-2 w-full rounded-xl px-3 py-2.5 text-sm"
              style={{ border: "1px solid #DDE0F0" }}
              disabled={submitting}
              placeholder="e.g. Chez Awa Boutique"
            />
          </label>

          <div className="grid sm:grid-cols-2 gap-4">
            <label className="block text-xs font-semibold uppercase tracking-wider">
              Category
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as (typeof CATEGORIES)[number])}
                className="mt-2 w-full rounded-xl px-3 py-2.5 text-sm"
                style={{ border: "1px solid #DDE0F0" }}
                disabled={submitting}
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-semibold uppercase tracking-wider">
              Region (Senegal)
              <select
                required
                value={region}
                onChange={(e) => setRegion(e.target.value)}
                className="mt-2 w-full rounded-xl px-3 py-2.5 text-sm"
                style={{ border: "1px solid #DDE0F0" }}
                disabled={submitting}
              >
                <option value="">Select region</option>
                {REGIONS.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </label>
          </div>

          <label className="block text-xs font-semibold uppercase tracking-wider">
            Email
            <input
              type="email"
              required
              value={businessEmail}
              onChange={(e) => setBusinessEmail(e.target.value)}
              className="mt-2 w-full rounded-xl px-3 py-2.5 text-sm"
              style={{ border: "1px solid #DDE0F0" }}
              disabled={submitting}
            />
          </label>

          <label className="block text-xs font-semibold uppercase tracking-wider">
            Phone / WhatsApp
            <input
              type="tel"
              required
              placeholder="+221 77 000 0000"
              value={businessPhone}
              onChange={(e) => setBusinessPhone(e.target.value)}
              className="mt-2 w-full rounded-xl px-3 py-2.5 text-sm"
              style={{ border: "1px solid #DDE0F0" }}
              disabled={submitting}
            />
          </label>

          <label className="block text-xs font-semibold uppercase tracking-wider">
            Your name (founder on this Kebu ID)
            <input
              required
              value={founderName}
              onChange={(e) => setFounderName(e.target.value)}
              className="mt-2 w-full rounded-xl px-3 py-2.5 text-sm"
              style={{ border: "1px solid #DDE0F0" }}
              disabled={submitting}
            />
          </label>

          <div>
            <p className="text-xs font-semibold uppercase tracking-wider mb-2">
              What are you selling?
            </p>
            <p className="text-[11px] mb-3" style={{ color: KEBU.muted }}>
              Add a few real products to start. Price and stock are optional — add more any time from your
              business dashboard.
            </p>
            <div className="space-y-2">
              {products.map((row, i) => (
                <div key={i} className="grid grid-cols-[1fr,90px,70px,auto] gap-2 items-center">
                  <input
                    value={row.name}
                    onChange={(e) => updateRow(i, { name: e.target.value })}
                    placeholder="Product name"
                    maxLength={120}
                    className="rounded-lg px-2 py-2 text-sm"
                    style={{ border: "1px solid #DDE0F0" }}
                    disabled={submitting}
                  />
                  <input
                    value={row.priceXof}
                    onChange={(e) => updateRow(i, { priceXof: e.target.value.replace(/[^0-9]/g, "") })}
                    placeholder="XOF"
                    inputMode="numeric"
                    className="rounded-lg px-2 py-2 text-sm"
                    style={{ border: "1px solid #DDE0F0" }}
                    disabled={submitting}
                  />
                  <input
                    value={row.stockQty}
                    onChange={(e) => updateRow(i, { stockQty: e.target.value.replace(/[^0-9]/g, "") })}
                    placeholder="Stock"
                    inputMode="numeric"
                    className="rounded-lg px-2 py-2 text-sm"
                    style={{ border: "1px solid #DDE0F0" }}
                    disabled={submitting}
                  />
                  <button
                    type="button"
                    onClick={() => removeRow(i)}
                    disabled={submitting || products.length <= 1}
                    aria-label={`Remove row ${i + 1}`}
                    className="text-sm underline disabled:opacity-30"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={addRow}
              disabled={submitting || products.length >= 40}
              className="mt-3 text-sm font-semibold underline disabled:opacity-40"
              style={{ color: KEBU.orange }}
            >
              + Add another product
            </button>
          </div>

          {error && (
            <div role="alert" className="rounded-xl px-3 py-2 text-sm" style={{ background: "#FFF1F0", color: "#8B1E1E" }}>
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-full py-3 text-sm font-bold uppercase tracking-wider disabled:opacity-50"
            style={{ background: KEBU.orange, color: KEBU.black }}
          >
            {submitting ? "Registering your shop…" : "Register to sell on Kebu Shop"}
          </button>
        </form>
      </main>
    </AppShell>
  );
}
