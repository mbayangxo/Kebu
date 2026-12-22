"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CERTIFICATE_TYPES, type ProductGateCertificateRow } from "@/lib/business/product-gate";

type Option = { id: string; name: string };
type Capability = "none" | "requested" | "active" | "suspended" | "denied";
type Data = { capability: Capability; certificates: ProductGateCertificateRow[]; products: Option[] };

const field = "mt-1 block w-full rounded-md border border-[#d2cbd5] p-2 text-sm";
const card = "space-y-4 rounded-xl border border-[#ded7df] bg-white p-4 sm:p-6";
const button = "rounded-md bg-[#16142b] px-3 py-2 text-sm font-medium text-white disabled:opacity-50";

const CAPABILITY_MESSAGE: Record<Capability, string> = {
  none: "Product Gate is not available for this business yet. Ask an administrator to request it — Kebu reviews and grants it, never self-service.",
  requested: "A request for Product Gate is on file for this business and is waiting on Kebu review.",
  active: "",
  suspended: "Product Gate has been suspended for this business. Contact Kebu support if this is unexpected.",
  denied: "A request for Product Gate was reviewed and not granted for this business.",
};

const STATUS_LABEL: Record<string, string> = {
  pending: "Pending Kebu review",
  approved: "Approved",
  rejected: "Rejected",
};

function emptySubmission() {
  return { certificateType: "organic" as const, productId: "", ingredientName: "", issuingBody: "", certificateNumber: "", expiresAt: "" };
}

export function ProductGate({ id }: { id: string }) {
  const endpoint = `/api/businesses/${id}/product-gate`;
  const [data, setData] = useState<Data | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [form, setForm] = useState(emptySubmission());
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
      if (!abort.signal.aborted) setNote(e.message || "Could not load Product Gate.");
    });
    return () => abort.abort();
  }, [load]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!file) {
      setNote("Choose a certificate file to upload.");
      return;
    }
    setBusy(true);
    setNote("");
    try {
      const body = new FormData();
      body.set("file", file);
      body.set("certificateType", form.certificateType);
      if (form.productId) body.set("productId", form.productId);
      if (!form.productId && form.ingredientName) body.set("ingredientName", form.ingredientName);
      if (form.issuingBody) body.set("issuingBody", form.issuingBody);
      if (form.certificateNumber) body.set("certificateNumber", form.certificateNumber);
      if (form.expiresAt) body.set("expiresAt", form.expiresAt);
      const res = await fetch(endpoint, { method: "POST", body });
      if (!res.ok) throw new Error((await res.json()).error);
      setNote("Certificate submitted for Kebu review.");
      setForm(emptySubmission());
      setFile(null);
      await load();
    } catch (err) {
      setNote(err instanceof Error ? err.message : "Could not submit the certificate.");
    } finally {
      setBusy(false);
    }
  }

  if (!data)
    return (
      <div className={card}>
        <p role="status">{note || "Loading Product Gate…"}</p>
        {login && (
          <a className="underline" href={`/login?next=${encodeURIComponent(`/business/${id}/product-gate`)}`}>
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

  return (
    <div className="space-y-6">
      {note && (
        <p role="status" className="rounded-lg bg-[#f2edf4] p-3 text-sm">
          {note}
        </p>
      )}
      <section className={card}>
        <div>
          <h2 className="text-xl font-semibold">Submit a certificate</h2>
          <p className="text-sm">
            Upload the certificate document (PDF, JPEG, PNG or WebP, up to 10 MB). A Kebu reviewer reads it and decides — Kebu does not check it against any
            certifying body&apos;s own registry, so this is a human review of the document you upload, not automated verification.
          </p>
        </div>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={submit}>
          <label>
            Certificate type
            <select className={field} value={form.certificateType} onChange={(e) => setForm({ ...form, certificateType: e.target.value as typeof form.certificateType })}>
              {CERTIFICATE_TYPES.map((c) => (
                <option value={c.type} key={c.type}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Product (if this certifies a catalog product)
            <select className={field} value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })}>
              <option value="">Not a catalog product — name an ingredient instead</option>
              {data.products.map((p) => (
                <option value={p.id} key={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          {!form.productId && (
            <label className="sm:col-span-2">
              Ingredient name (if not a catalog product)
              <input className={field} maxLength={160} value={form.ingredientName} onChange={(e) => setForm({ ...form, ingredientName: e.target.value })} />
            </label>
          )}
          <label>
            Issuing body (as shown on the certificate)
            <input className={field} maxLength={160} value={form.issuingBody} onChange={(e) => setForm({ ...form, issuingBody: e.target.value })} />
          </label>
          <label>
            Certificate number
            <input className={field} maxLength={80} value={form.certificateNumber} onChange={(e) => setForm({ ...form, certificateNumber: e.target.value })} />
          </label>
          <label>
            Expiration date (optional)
            <input className={field} type="date" value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} />
          </label>
          <label className="sm:col-span-2">
            Certificate file
            <input className={field} type="file" required accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <button className={`${button} sm:col-span-2 justify-self-start`} disabled={busy}>
            Submit for review
          </button>
        </form>
      </section>

      <section className={card}>
        <h2 className="text-xl font-semibold">Submitted certificates</h2>
        {!data.certificates.length && <p className="text-sm">No certificates submitted yet.</p>}
        {data.certificates.length > 0 && (
          <ul className="space-y-2">
            {data.certificates.map((c) => (
              <li key={c.id} className="rounded-lg border p-3 text-sm">
                <p>
                  <strong>{CERTIFICATE_TYPES.find((t) => t.type === c.certificate_type)?.label ?? c.certificate_type}</strong> ·{" "}
                  {data.products.find((p) => p.id === c.product_id)?.name ?? c.ingredient_name ?? "Unnamed subject"} ·{" "}
                  <span style={c.status === "approved" ? { color: "#1a7f37", fontWeight: 600 } : c.status === "rejected" ? { color: "#b42318", fontWeight: 600 } : undefined}>
                    {STATUS_LABEL[c.status] ?? c.status}
                  </span>
                </p>
                <p>
                  {c.file_name} · submitted {new Date(c.created_at).toLocaleDateString()}
                  {c.expires_at ? ` · expires ${c.expires_at}` : ""}
                </p>
                {c.reviewed_note && <p>Kebu review note: {c.reviewed_note}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
