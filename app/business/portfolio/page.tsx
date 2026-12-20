"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/app/components/app-shell";
type Production = { planned: number; running: number; held: number };
type Company = {
  id: string;
  name: string;
  kebuId: string;
  role: string;
  activeProjects: number;
  blockedProjects: number;
  myOpenTasks: number;
  myOpenHR: number;
};
export default function Page() {
  const [production, setProduction] = useState<Record<string, Production> | null>(null);
  const [query, setQuery] = useState("");
  const [holdsOnly, setHoldsOnly] = useState(false);
  const [rows, setRows] = useState<Company[]>([]),
    [stamp, setStamp] = useState(""),
    [error, setError] = useState<string | null>(null),
    [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/businesses/portfolio", { cache: "no-store" }),
        d = await r.json();
      if (!r.ok) throw Error(d.error);
      setRows(d.companies);
      setProduction(d.production ?? null);
      if (!d.production) setHoldsOnly(false);
      setStamp(d.refreshedAt);
    } catch (e) {
      setRows([]);
      setStamp("");
      setProduction(null);
      setError(
        e instanceof Error ? e.message : "Could not load your companies.",
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  const visible = rows.filter((row) =>
    (!holdsOnly || !!production?.[row.id]?.held) &&
    [row.name, row.kebuId].some((value) => value?.toLowerCase().includes(query.trim().toLowerCase()))
  );
  const facilities = rows.flatMap((row) => production?.[row.id] ? [production[row.id]] : []);
  const held = facilities.reduce((sum, item) => sum + item.held, 0);
  return (
    <AppShell title="My companies">
      <main className="mx-auto max-w-5xl space-y-6 p-6">
        <h1 className="text-3xl font-semibold">My companies</h1>
        <p>
          Each company keeps its own people, files and permissions. This view covers your active memberships.
        </p>
        <button
          className="min-h-11 underline"
          onClick={() => { setLoading(true); setError(null); void load(); }}
          disabled={loading}
        >
          Refresh companies
        </button>
        {error && <p role="alert">{error}</p>}
        {!loading && !error && rows.length > 0 && (
          <section className="space-y-3">
            <label className="block">
              Find a company
              <input className="mt-1 block w-full rounded-lg border p-3" type="search"
                placeholder="Company name or Kebu ID" value={query} onChange={(event) => setQuery(event.target.value)} />
            </label>
            {!production && <p role="status">Production counts unavailable. Refresh to retry.</p>}
            {facilities.length > 0 && (
              <div className="space-y-2 rounded-xl bg-stone-100 p-4 text-stone-950">
                <h2 className="font-semibold">Production across {facilities.length} authorized companies</h2>
                <p>{facilities.reduce((n, f) => n + f.planned, 0)} planned · {facilities.reduce((n, f) => n + f.running, 0)} in progress, including {held} on hold</p>
                <label><input type="checkbox" checked={holdsOnly} onChange={(event) => setHoldsOnly(event.target.checked)} /> Only show companies with quality holds</label>
              </div>
            )}
            <p role="status">{visible.length} of {rows.length} companies shown</p>
          </section>
        )}
        {loading ? (
          <p role="status">Loading companies…</p>
        ) : (
          visible.map((row) => (
            <article className="rounded-2xl border bg-white p-5" key={row.id}>
              <h2 className="text-xl font-semibold">
                <Link
                  className="underline"
                  href={`/business/${row.id}/workplace`}
                >
                  {row.name}
                </Link>
              </h2>
              <p>
                {row.kebuId} · {row.role}
              </p>
              <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
                {[
                  [row.activeProjects, "Active projects"],
                  [row.blockedProjects, "Blocked projects"],
                  [row.myOpenTasks, "My open tasks"],
                  [row.myOpenHR, "My open HR requests"],
                ].map(([n, label]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd className="text-2xl font-semibold">{n}</dd>
                  </div>
                ))}
              </dl>
              {production?.[row.id] && (
                <Link className="mt-4 block underline" href={`/business/${row.id}/manufacturing`}>
                  Manufacturing · {production[row.id].planned} planned · {production[row.id].running} in progress · {production[row.id].held} held
                </Link>
              )}
            </article>
          ))
        )}
        {!loading && !error && !rows.length && (
          <p>
            No active company memberships.{" "}
            <Link href="/business/new" className="underline">
              Create a business
            </Link>
          </p>
        )}
        {stamp && (
          <p className="text-sm">
            Refreshed {new Date(stamp).toLocaleString()}
          </p>
        )}
      </main>
    </AppShell>
  );
}
