"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { AppShell } from "@/app/components/app-shell";
import { KEBU } from "@/lib/kebu-brand";

type Business = {
  id: string;
  public_kebu_id: string;
  legal_name: string;
  trading_name: string | null;
};

const field = "w-full px-3.5 py-2.5 text-sm rounded-xl outline-none";
const fieldStyle = { background: KEBU.white, border: `1px solid ${KEBU.border}`, color: KEBU.black };
const label = "text-xs font-bold mb-1.5 block";

function NewRfqInner() {
  const router = useRouter();
  const search = useSearchParams();
  const sellerKebuId = search.get("seller") ?? "";
  const sellerName = search.get("name") ?? "that business";

  const [businesses, setBusinesses] = useState<Business[] | null>(null);
  const [buyerBusinessId, setBuyerBusinessId] = useState("");
  const [product, setProduct] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState("units");
  const [targetPrice, setTargetPrice] = useState("");
  const [mode, setMode] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [terms, setTerms] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/businesses", { credentials: "include" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(data.businesses)) throw new Error();
      const list: Business[] = data.businesses;
      setBusinesses(list);
      if (list.length === 1) setBuyerBusinessId(list[0].id);
    })().catch(() => setLoadError(true));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!buyerBusinessId) {
      setError("Choose which of your businesses is sending this RFQ.");
      return;
    }
    const quantityNum = Number(quantity);
    const priceNum = Number(targetPrice);
    if (!Number.isFinite(quantityNum) || quantityNum <= 0) {
      setError("Enter a valid quantity.");
      return;
    }
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      setError("Enter a valid target price.");
      return;
    }
    if (mode && terms.length > 1000) {
      setError("Keep delivery and payment terms under 1,001 characters with a production brief.");
      return;
    }
    setSubmitting(true);
    const fields = new FormData(e.currentTarget as HTMLFormElement);
    const res = await fetch("/api/b2b/rfq", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        buyerBusinessId,
        sellerKebuId,
        manufacturing: mode ? {
          mode,
          specification: fields.get("specification"),
          packaging: fields.get("packaging"),
          sample: fields.has("sample"),
          proof: fields.has("proof"),
          negotiateMinimum: fields.has("negotiateMinimum"),
        } : undefined,
        product,
        quantity: Math.round(quantityNum),
        unit,
        targetPriceMinor: Math.round(priceNum),
        currency: "XOF",
        terms,
        note,
      }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setSubmitting(false);
    if (!res || !data || (res.ok && !data.threadId)) {
      setError("Delivery is uncertain. Check your quote requests before trying again.");
      return;
    }
    if (!res.ok) {
      setError(data.error ?? "Could not send the RFQ.");
      return;
    }
    router.push(`/b2b/rfq/${data.threadId}`);
  }

  if (!sellerKebuId) {
    return (
      <AppShell title="Request a quote">
        <div className="max-w-xl mx-auto px-4 py-10">
          <p className="text-sm" style={{ color: KEBU.muted }}>
            Start a quote request from a business in the{" "}
            <Link href="/b2b" className="font-bold" style={{ color: KEBU.orange }}>
              Askaan directory
            </Link>
            .
          </p>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title="Request a quote">
      <div className="max-w-xl mx-auto px-4 py-10">
        <p className="text-[10px] font-bold uppercase tracking-[0.28em] mb-2" style={{ color: KEBU.orange }}>
          Askaan · Request a quote
        </p>
        <h1 className="text-2xl font-bold mb-2" style={{ fontFamily: "var(--font-fraunces)", color: KEBU.black }}>
          Quote request to {sellerName}
        </h1>
        <p className="text-sm mb-6" style={{ color: KEBU.muted }}>
          Send a real negotiation thread — {sellerName} can counter, accept or decline, and you can go back and
          forth until you agree on terms.
        </p>

        {loadError ? (
          <p role="alert">Could not load your businesses. <button className="underline" onClick={() => window.location.reload()}>Try again</button></p>
        ) : !businesses ? (
          <p role="status">Loading your businesses…</p>
        ) : businesses.length === 0 ? (
          <div className="rounded-xl p-5" style={{ background: KEBU.errorBg, border: "1px solid rgba(139,30,30,0.15)" }}>
            <p className="text-sm font-bold mb-2" style={{ color: KEBU.errorText }}>
              You need a Kebu business to send an RFQ.
            </p>
            <Link
              href="/business/register"
              className="inline-flex items-center gap-1.5 text-xs font-bold px-4 py-2 rounded-xl"
              style={{ background: KEBU.orange, color: KEBU.white }}
            >
              Register your business →
            </Link>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4 rounded-2xl p-5" style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}>
            {businesses.length === 1 && <p className="text-sm">Sending as <strong>{businesses[0].trading_name || businesses[0].legal_name}</strong></p>}
            {businesses.length > 1 && (
              <div>
                <label className={label} style={{ color: KEBU.black }}>Sending as</label>
                <select
                  className={field}
                  style={fieldStyle}
                  value={buyerBusinessId}
                  onChange={(e) => setBuyerBusinessId(e.target.value)}
                  required
                >
                  <option value="" disabled>Choose a business…</option>
                  {businesses.map((b) => (
                    <option key={b.id} value={b.id}>{b.trading_name || b.legal_name}</option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className={label} style={{ color: KEBU.black }}>Product or service</label>
              <input className={field} style={fieldStyle} value={product} onChange={(e) => setProduct(e.target.value)} minLength={2} maxLength={160} required placeholder="e.g. 500kg bags of rice" />
            </div>

            <label className={label} style={{ color: KEBU.black }}>
              Request type
              <select className={field} style={fieldStyle} value={mode} onChange={(e) => setMode(e.target.value)}>
                <option value="">Standard quote</option>
                {["White label", "Private label", "Custom manufacturing", "Co-packing", "Packaging only"].map((kind) => (
                  <option key={kind}>{kind}</option>
                ))}
              </select>
            </label>
            {mode && (
              <fieldset className="min-w-0 space-y-3 rounded-xl bg-orange-50 p-4 text-sm text-black">
                <legend className="font-bold">Production brief</legend>
                <label className="block">
                  {mode === "Packaging only" ? "Format and dimensions" : "Materials, ingredients or formulation requirements"}
                  <textarea className={field} style={fieldStyle} required name="specification" minLength={5} maxLength={400} />
                </label>
                <label className="block">
                  Packaging, materials, colors and finish
                  <textarea className={field} style={fieldStyle} required name="packaging" minLength={5} maxLength={300} />
                </label>
                <label className="block"><input type="checkbox" name="sample" /> Request a sample before production</label>
                <label className="block"><input type="checkbox" name="proof" /> Require artwork approval before printing</label>
                <label className="block"><input type="checkbox" name="negotiateMinimum" defaultChecked /> Ask for minimum quantities and price breaks</label>
                <p className="text-xs">These requests become part of the opening offer. Confirm them again when negotiating changes.</p>
              </fieldset>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={label} style={{ color: KEBU.black }}>Quantity</label>
                <input className={field} style={fieldStyle} type="number" min={1} step={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} required />
              </div>
              <div>
                <label className={label} style={{ color: KEBU.black }}>Unit</label>
                <input className={field} style={fieldStyle} value={unit} onChange={(e) => setUnit(e.target.value)} maxLength={40} placeholder="bags, units, kg…" />
              </div>
            </div>

            <div>
              <label className={label} style={{ color: KEBU.black }}>Your target price (XOF, total)</label>
              <input className={field} style={fieldStyle} type="number" min={0} step={1} value={targetPrice} onChange={(e) => setTargetPrice(e.target.value)} required />
            </div>

            <div>
              <label className={label} style={{ color: KEBU.black }}>Terms (delivery, payment…)</label>
              <textarea className={`${field} min-h-24`} style={fieldStyle} value={terms} onChange={(e) => setTerms(e.target.value)} minLength={10} maxLength={mode ? 1000 : 2000} required placeholder="e.g. Net 30, delivered to Dakar port, within 3 weeks" />
            </div>

            <div>
              <label className={label} style={{ color: KEBU.black }}>Note (optional)</label>
              <textarea className={`${field} min-h-16`} style={fieldStyle} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
            </div>

            {error && (
              <p role="alert" className="text-sm font-bold" style={{ color: KEBU.errorText }}>{error}</p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl text-sm font-bold text-white disabled:opacity-50"
              style={{ background: KEBU.orange }}
            >
              {submitting ? "Sending…" : "Send quote request"}
            </button>
          </form>
        )}
      </div>
    </AppShell>
  );
}

export default function NewRfqPage() {
  return (
    <Suspense fallback={null}>
      <NewRfqInner />
    </Suspense>
  );
}
