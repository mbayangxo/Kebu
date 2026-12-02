"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { AppShell } from "@/app/components/app-shell";
import { KEBU } from "@/lib/kebu-brand";

const CATEGORIES = [
  "agriculture",
  "fashion",
  "beauty",
  "food",
  "retail",
  "technology",
  "education",
  "services",
  "tourism",
  "construction",
  "manufacturing",
  "health",
  "other",
] as const;

// Senegal is the only country module this slice's registration wizard
// supports today (see lib/kebu-id/countries) — same real constraint, not a
// shortcut invented for this page.
const REGIONS = [
  "Dakar",
  "Thiès",
  "Diourbel",
  "Fatick",
  "Kaolack",
  "Kaffrine",
  "Kolda",
  "Louga",
  "Matam",
  "Saint-Louis",
  "Sédhiou",
  "Tambacounda",
  "Ziguinchor",
];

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

export default function StoreOnboardPage() {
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
          : `store-onboard-${Date.now()}-${Math.random().toString(36).slice(2)}`;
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

    if (!storeName.trim()) return setError("Enter your store's name.");
    if (!region) return setError("Choose where your store is.");
    if (!businessEmail.trim() || !businessPhone.trim()) return setError("Enter a business email and phone/WhatsApp number.");
    if (!founderName.trim()) return setError("Enter your name — you'll be the founder on this Kebu ID.");
    if (!filledProducts.length) return setError("Add at least one real product from your store, so your register isn't empty.");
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
        router.replace("/login?next=/store/onboard");
        return;
      }
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Could not bring your store onto Kebu. Try again.");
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
      <AppShell title="Store live on Kebu">
        <main className="max-w-xl mx-auto px-5 py-10">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] mb-3" style={{ color: KEBU.orange }}>
            Store onboarded
          </p>
          <h1 className="text-3xl font-bold mb-4" style={{ fontFamily: "var(--font-fraunces)" }}>
            {storeName} is on Kebu
          </h1>

          <ul className="space-y-2 mb-6 text-sm" style={{ color: KEBU.muted }}>
            <li>✓ Kebu ID created — {result.business.publicKebuId}</li>
            <li>
              {result.productsAdded} product{result.productsAdded === 1 ? "" : "s"} added to your catalog
              {result.productsFailed.length > 0 ? ` (${result.productsFailed.length} could not be added — see below)` : ""}
            </li>
            <li>{result.published ? "✓ Site published" : `Not published yet: ${result.publishError}`}</li>
            <li>{result.shopOpened ? "✓ Shop open — eligible for /shop/browse" : `Shop not open yet: ${result.shopOpenError}`}</li>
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
            <Link
              href={result.posAdminUrl}
              className="block rounded-full px-5 py-3 text-center text-sm font-bold text-white"
              style={{ background: KEBU.orange }}
            >
              Enroll this device as your register →
            </Link>
            <Link href={result.storeUrl} className="block rounded-full border px-5 py-3 text-center text-sm font-bold">
              View your storefront
            </Link>
            <Link href={result.browseUrl} className="block rounded-full border px-5 py-3 text-center text-sm font-bold">
              See it on Kebu Shop browse
            </Link>
          </div>
        </main>
      </AppShell>
    );
  }

  return (
    <AppShell title="Bring your store to Kebu POS">
      <main className="max-w-xl mx-auto px-5 py-10">
        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] mb-3" style={{ color: KEBU.orange }}>
          Already selling? Come onto Kebu
        </p>
        <h1 className="text-3xl font-bold mb-2" style={{ fontFamily: "var(--font-fraunces)" }}>
          Bring your store onto Kebu POS
        </h1>
        <p className="text-sm mb-6" style={{ color: KEBU.muted, lineHeight: 1.7 }}>
          For a store that already operates and has no Kebu presence yet. Takes a few minutes: real Kebu
          ID, your first products, and a working register — ready to ring up sales today.
        </p>

        <form id={formId} onSubmit={onSubmit} className="space-y-5 rounded-2xl p-5 sm:p-6" style={{ background: "#fff", border: "1px solid #DDE0F0" }}>
          <label className="block text-xs font-semibold uppercase tracking-wider">
            Store name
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
            Business email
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
            Business phone / WhatsApp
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
              A few real products from your store
            </p>
            <p className="text-[11px] mb-3" style={{ color: KEBU.muted }}>
              Price and stock are optional — you can price items at the register with cash sales, or fill
              them in now. Add more later from your business dashboard.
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
            {submitting ? "Bringing your store onto Kebu…" : "Bring my store onto Kebu POS"}
          </button>
        </form>
      </main>
    </AppShell>
  );
}
