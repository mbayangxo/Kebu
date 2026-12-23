"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type AttributedCount = { key: string; label: string; count: number };

type Report = {
  generatedAt: string;
  window: string;
  dataSources: Record<string, string>;
  totals: Record<string, number>;
  byWebsite: AttributedCount[];
  byBusiness: AttributedCount[];
  byEndpointPath: AttributedCount[];
  byAiAction: AttributedCount[];
  byEnvironment: { label: string; count: number }[];
  unattributedNote: string;
  notes: string[];
};

function Table({ title, rows }: { title: string; rows: AttributedCount[] }) {
  return (
    <div className="bg-white border border-border rounded-2xl p-6">
      <h3 className="text-sm font-bold mb-3">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">No rows in this window.</p>
      ) : (
        <ul className="text-xs space-y-1">
          {rows.map((r) => (
            <li key={r.key} className="flex justify-between gap-2 border-b border-border/30 pb-1">
              <span className="font-mono truncate">{r.label}</span>
              <span className="font-bold">{r.count}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function RequestIntelligencePage() {
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [windowSel, setWindowSel] = useState<"24h" | "7d" | "30d">("7d");

  useEffect(() => {
    void (async () => {
      const res = await fetch(`/api/admin/infrastructure/requests?window=${windowSel}`, { credentials: "include" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? "Could not load request intelligence.");
        return;
      }
      setError(null);
      setData(json);
    })();
  }, [windowSel]);

  return (
    <div className="min-h-screen bg-warm-ivory">
      <div className="bg-deep-green text-ivory py-10 px-4">
        <div className="max-w-6xl mx-auto">
          <p className="text-gold text-xs font-semibold uppercase tracking-widest mb-2">Internal · Team only</p>
          <h1 className="font-display text-3xl font-bold">Request Intelligence</h1>
          <Link href="/admin/infrastructure" className="inline-block mt-2 underline text-ivory/80 text-sm">
            ← Kebu Infrastructure
          </Link>
          <div className="flex gap-2 mt-4">
            {(["24h", "7d", "30d"] as const).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => setWindowSel(w)}
                className={`rounded-full px-3 py-1 text-xs font-bold ${windowSel === w ? "bg-gold text-deep-green" : "bg-white/10 text-ivory"}`}
              >
                {w}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 py-10 space-y-6">
        {error ? <p className="text-red-700">{error}</p> : null}
        {!data && !error ? <p className="text-muted">Loading…</p> : null}
        {data ? (
          <>
            <div className="bg-white border border-border rounded-2xl p-6">
              <h2 className="text-sm font-bold mb-3">Data sources (real availability, never fabricated)</h2>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                {Object.entries(data.dataSources).map(([k, v]) => (
                  <div key={k} className="border border-border/40 rounded-xl p-3 text-center">
                    <p className="font-mono mb-1">{k}</p>
                    <p
                      className={`font-bold uppercase ${v === "available" ? "text-emerald-700" : v === "not_yet_accumulating" ? "text-amber-700" : "text-red-700"}`}
                    >
                      {v.replace(/_/g, " ")}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {Object.entries(data.totals).map(([k, v]) => (
                <div key={k} className="bg-white border border-border rounded-2xl p-5 text-center">
                  <p className="font-display text-3xl font-bold text-deep-green">{v}</p>
                  <p className="text-xs text-muted mt-1">{k}</p>
                </div>
              ))}
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              <Table title="By website (subdomain)" rows={data.byWebsite} />
              <Table title="By business" rows={data.byBusiness} />
              <Table title="By endpoint path" rows={data.byEndpointPath} />
              <Table title="By AI action" rows={data.byAiAction} />
            </div>

            <div className="bg-white border border-border rounded-2xl p-6">
              <h3 className="text-sm font-bold mb-2">By environment</h3>
              <p className="text-xs">{data.byEnvironment.map((e) => `${e.label}: ${e.count}`).join(" · ")}</p>
              <p className="text-xs text-amber-800 mt-3">{data.unattributedNote}</p>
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
