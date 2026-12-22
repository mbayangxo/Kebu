"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";

type Row = { id: string; name: string; category: string; status: string; reviewedNote: string | null; updatedAt: string | null };
const CAPABILITIES = [
  ["inventory_lots", "Inventory Lots"],
  ["recipe_lab", "Recipe Lab"],
  ["manufacturing", "Manufacturing"],
  ["quality_control", "Quality Control"],
  ["warehouse", "Warehouse"],
  ["procurement", "Procurement"],
  ["product_gate", "Product Gate"],
  ["forecasting", "Forecasting"],
  ["recall_management", "Recall Management"],
] as const;

export default function Page() {
  const [capability, setCapability] = useState<string>("inventory_lots");
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await fetch(`/api/admin/business-capabilities?capability=${capability}`),
        d = await r.json();
      if (!r.ok) throw Error(d.error);
      setRows(d.businesses);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load businesses.");
    }
  }, [capability]);
  useEffect(() => {
    void load();
  }, [load]);

  async function decide(e: FormEvent<HTMLFormElement>, row: Row) {
    e.preventDefault();
    setBusy(true);
    const f = new FormData(e.currentTarget);
    try {
      const r = await fetch("/api/admin/business-capabilities", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ businessId: row.id, capability, decision: f.get("decision"), note: f.get("note") }),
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
      <h1 className="text-3xl font-semibold">Business capability grants</h1>
      <p>
        Eligibility is derived from the business&apos;s category (food, manufacturing, agriculture, health). Granting &quot;active&quot; is always a
        human decision — eligibility alone never activates a capability. Food-safety and recall compliance depend on this review being real, not a
        rubber stamp.
      </p>
      <label className="block text-sm">
        Capability
        <select className="ml-2 rounded border p-2" value={capability} onChange={(e) => setCapability(e.target.value)}>
          {CAPABILITIES.map(([key, label]) => (
            <option value={key} key={key}>
              {label}
            </option>
          ))}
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
            {row.name} · {row.category}
          </h2>
          <p>
            Current status: <strong>{row.status}</strong>
            {row.updatedAt ? ` · reviewed ${new Date(row.updatedAt).toLocaleString()}` : ""}
          </p>
          {row.reviewedNote && <p>Note on file: {row.reviewedNote}</p>}
          <form onSubmit={(e) => void decide(e, row)}>
            <fieldset disabled={busy} className="space-y-3">
              <label className="block">
                Decision{" "}
                <select name="decision" className="border p-2" defaultValue="active">
                  <option value="active">Grant (active)</option>
                  <option value="suspended">Suspend</option>
                  <option value="denied">Deny</option>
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
      {!rows.length && !error && <p>No food, manufacturing, agriculture or health businesses found.</p>}
    </main>
  );
}
