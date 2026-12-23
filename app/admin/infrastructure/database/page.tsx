"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type TableStatus = { reachable: boolean; approxCount: number | null; error?: string };

type Response = {
  generatedAt: string;
  connectedProject: { configured: boolean; url: string | null; note: string };
  migrations: { canonical: number; archived: number };
  coreTables: Record<string, TableStatus>;
  hostedProjectRoster: Record<string, { role: string; status: string; note: string }>;
  notes: string[];
};

export default function DatabaseServicesPage() {
  const [data, setData] = useState<Response | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/admin/infrastructure/database", { credentials: "include" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? "Could not load database status.");
        return;
      }
      setData(json);
    })();
  }, []);

  return (
    <div className="min-h-screen bg-warm-ivory">
      <div className="bg-deep-green text-ivory py-10 px-4">
        <div className="max-w-5xl mx-auto">
          <p className="text-gold text-xs font-semibold uppercase tracking-widest mb-2">Internal · Team only</p>
          <h1 className="font-display text-3xl font-bold">Database and Services</h1>
          <Link href="/admin/infrastructure" className="inline-block mt-2 underline text-ivory/80 text-sm">
            ← Kebu Infrastructure
          </Link>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 py-10 space-y-6">
        {error ? <p className="text-red-700">{error}</p> : null}
        {!data && !error ? <p className="text-muted">Loading…</p> : null}
        {data ? (
          <>
            <div className="bg-white border border-border rounded-2xl p-6">
              <h2 className="text-sm font-bold mb-2">Connected project (this running app)</h2>
              <p className="text-sm font-mono">{data.connectedProject.url ?? "not configured"}</p>
              <p className="text-xs text-muted mt-2">{data.connectedProject.note}</p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="bg-white border border-border rounded-2xl p-5 text-center">
                <p className="font-display text-3xl font-bold text-deep-green">{data.migrations.canonical}</p>
                <p className="text-xs text-muted mt-1">Canonical migrations (supabase/migrations)</p>
              </div>
              <div className="bg-white border border-border rounded-2xl p-5 text-center">
                <p className="font-display text-3xl font-bold text-deep-green">{data.migrations.archived}</p>
                <p className="text-xs text-muted mt-1">Archived legacy migrations</p>
              </div>
            </div>

            <div className="bg-white border border-border rounded-2xl p-6">
              <h2 className="text-sm font-bold mb-3">Core tables (live reachability + approx row count)</h2>
              <div className="grid sm:grid-cols-2 gap-2 text-xs">
                {Object.entries(data.coreTables).map(([table, status]) => (
                  <div key={table} className="flex justify-between border-b border-border/30 pb-1">
                    <span className="font-mono">{table}</span>
                    <span className={status.reachable ? "text-emerald-700" : "text-red-700"}>
                      {status.reachable ? `${status.approxCount}` : status.error ?? "unreachable"}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-border rounded-2xl p-6">
              <h2 className="text-sm font-bold mb-3">Hosted project roster</h2>
              <div className="space-y-3 text-sm">
                {Object.entries(data.hostedProjectRoster).map(([key, p]) => (
                  <div key={key} className="border-b border-border/30 pb-2">
                    <p>
                      <strong className="capitalize">{key.replace(/([A-Z])/g, " $1")}</strong> — {p.role} ·{" "}
                      <span className={p.status === "active" ? "text-emerald-700" : "text-amber-700"}>{p.status}</span>
                    </p>
                    <p className="text-xs text-muted">{p.note}</p>
                  </div>
                ))}
              </div>
            </div>

            <ul className="text-xs text-muted space-y-1">
              {data.notes.map((n) => (
                <li key={n}>· {n}</li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </div>
  );
}
