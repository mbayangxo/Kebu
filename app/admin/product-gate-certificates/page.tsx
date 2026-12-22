"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";

type Row = {
  id: string;
  business_name: string;
  product_name: string | null;
  ingredient_name: string | null;
  certificate_type: string;
  issuing_body: string | null;
  certificate_number: string | null;
  file_name: string;
  expires_at: string | null;
  status: string;
  reviewed_note: string | null;
  downloadUrl: string | null;
};

export default function Page() {
  const [statusFilter, setStatusFilter] = useState<"pending" | "approved" | "rejected" | "">("pending");
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await fetch(`/api/admin/product-gate-certificates${statusFilter ? `?status=${statusFilter}` : ""}`),
        d = await r.json();
      if (!r.ok) throw Error(d.error);
      setRows(d.certificates);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load certificates.");
    }
  }, [statusFilter]);
  useEffect(() => {
    void load();
  }, [load]);

  async function decide(e: FormEvent<HTMLFormElement>, row: Row) {
    e.preventDefault();
    setBusy(true);
    const f = new FormData(e.currentTarget);
    try {
      const r = await fetch("/api/admin/product-gate-certificates", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ certificateId: row.id, decision: f.get("decision"), note: f.get("note") }),
        }),
        d = await r.json();
      if (!r.ok) throw Error(d.error);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save decision.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-4xl space-y-6 p-6">
      <Link href="/admin/record" className="underline">
        Kebu Record
      </Link>
      <h1 className="text-3xl font-semibold">Product Gate certificates</h1>
      <p>
        Open and read each uploaded certificate yourself. Kebu has no integration with any certifying body&apos;s own registry — this is a human review of
        the document, not automated verification. Approving or rejecting is permanent until a new certificate is submitted.
      </p>
      <label className="block text-sm">
        Status
        <select className="ml-2 rounded border p-2" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}>
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="">All</option>
        </select>
      </label>
      {error && (
        <p role="alert">
          {error}{" "}
          <button className="underline" onClick={() => void load()}>
            Retry
          </button>
        </p>
      )}
      {rows.map((row) => (
        <section className="space-y-3 rounded-xl border p-5" key={row.id}>
          <h2 className="font-semibold">
            {row.business_name} · {row.product_name ?? row.ingredient_name ?? "Unnamed subject"}
          </h2>
          <p>
            {row.certificate_type} · {row.issuing_body || "Issuing body not given"} {row.certificate_number ? `· #${row.certificate_number}` : ""}
            {row.expires_at ? ` · expires ${row.expires_at}` : ""}
          </p>
          <p>
            Current status: <strong>{row.status}</strong>
          </p>
          {row.reviewed_note && <p>Note on file: {row.reviewed_note}</p>}
          {row.downloadUrl ? (
            <a className="underline" href={row.downloadUrl} target="_blank" rel="noopener noreferrer">
              Open {row.file_name}
            </a>
          ) : (
            <p>Could not create a download link for {row.file_name}.</p>
          )}
          <form onSubmit={(e) => void decide(e, row)}>
            <fieldset disabled={busy} className="space-y-3">
              <label className="block">
                Decision{" "}
                <select name="decision" className="border p-2" defaultValue="approved">
                  <option value="approved">Approve</option>
                  <option value="rejected">Reject</option>
                </select>
              </label>
              <label className="block">
                Review note
                <textarea required name="note" minLength={1} maxLength={2000} className="block w-full rounded border p-3" />
              </label>
              <button className="min-h-11 rounded-full bg-[#FF5500] px-5 text-white">Save decision</button>
            </fieldset>
          </form>
        </section>
      ))}
      {!rows.length && !error && <p>No certificates to review.</p>}
    </main>
  );
}
