"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Domain = {
  id: string;
  hostname: string;
  status: string;
  isPrimary: boolean;
  provider: string;
  verifiedAt: string | null;
  lastCheckAt: string | null;
  lastError: string | null;
  createdAt: string;
  website: string | null;
  projectTitle: string | null;
  businessName: string | null;
  businessKebuId: string | null;
};

type Response = {
  generatedAt: string;
  total: number;
  byStatus: Record<string, number>;
  domains: Domain[];
  hostingAutoSsl: boolean;
  notes: string[];
};

export default function DomainCenterPage() {
  const [data, setData] = useState<Response | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>("all");

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/admin/infrastructure/domains", { credentials: "include" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? "Could not load domains.");
        return;
      }
      setData(json);
    })();
  }, []);

  const rows = data ? data.domains.filter((d) => filter === "all" || d.status === filter) : [];

  return (
    <div className="min-h-screen bg-warm-ivory">
      <div className="bg-deep-green text-ivory py-10 px-4">
        <div className="max-w-6xl mx-auto">
          <p className="text-gold text-xs font-semibold uppercase tracking-widest mb-2">Internal · Team only</p>
          <h1 className="font-display text-3xl font-bold">Domain Center</h1>
          <Link href="/admin/infrastructure" className="inline-block mt-2 underline text-ivory/80 text-sm">
            ← Kebu Infrastructure
          </Link>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 py-10 space-y-6">
        {error ? <p className="text-red-700">{error}</p> : null}
        {!data && !error ? <p className="text-muted">Loading…</p> : null}
        {data ? (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {[
                ["Total domains", data.total],
                ["Verified", data.byStatus.verified ?? 0],
                ["Pending", data.byStatus.pending ?? 0],
                ["Failed", data.byStatus.failed ?? 0],
              ].map(([label, value]) => (
                <div key={label as string} className="bg-white border border-border rounded-2xl p-5 text-center">
                  <p className="font-display text-3xl font-bold text-deep-green">{value as number}</p>
                  <p className="text-xs text-muted mt-1">{label as string}</p>
                </div>
              ))}
            </div>

            <p className="text-sm">
              Hosting auto-SSL (shared Vercel project): <strong>{data.hostingAutoSsl ? "configured" : "not configured in this environment"}</strong>
            </p>

            <div className="flex gap-2">
              {["all", "verified", "pending", "failed"].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setFilter(s)}
                  className={`rounded-full px-3 py-1 text-xs font-bold border ${filter === s ? "bg-deep-green text-ivory" : "bg-white"}`}
                >
                  {s}
                </button>
              ))}
            </div>

            <div className="bg-white border border-border rounded-2xl p-6 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-muted border-b">
                    <th className="py-2 pr-4">Hostname</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 pr-4">Business</th>
                    <th className="py-2 pr-4">Website</th>
                    <th className="py-2 pr-4">Last error</th>
                    <th className="py-2">Created</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((d) => (
                    <tr key={d.id} className="border-b border-border/40">
                      <td className="py-2 pr-4 font-mono text-xs">
                        {d.hostname} {d.isPrimary ? <span className="text-gold">★</span> : null}
                      </td>
                      <td className="py-2 pr-4 capitalize">{d.status}</td>
                      <td className="py-2 pr-4 text-xs">{d.businessName ?? "—"}</td>
                      <td className="py-2 pr-4 font-mono text-xs">{d.website ?? "—"}</td>
                      <td className="py-2 pr-4 text-xs text-red-700">{d.lastError ?? ""}</td>
                      <td className="py-2 text-xs">{new Date(d.createdAt).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.length === 0 ? <p className="text-sm text-muted mt-3">No domains match this filter.</p> : null}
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
