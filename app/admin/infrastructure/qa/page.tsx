"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Workflow = { file: string; name: string | null; gatedOnVar: string | null };
type Gate = { gate: string; workflow?: string; gatedOnVar?: string; status: string; realBlocker?: string };

type Response = {
  generatedAt: string;
  workflows: Workflow[];
  knownGates: Gate[];
  ciGateChain: string;
  authoritativeRegistry: { note: string; seeAlso: string[] };
};

export default function QaReleaseCenterPage() {
  const [data, setData] = useState<Response | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/admin/infrastructure/qa", { credentials: "include" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? "Could not load QA status.");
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
          <h1 className="font-display text-3xl font-bold">QA and Release Center</h1>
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
              <h2 className="text-sm font-bold mb-3">Known release gates</h2>
              <div className="space-y-3">
                {data.knownGates.map((g) => (
                  <div key={g.gate} className="border-b border-border/30 pb-3">
                    <p className="font-semibold text-sm">{g.gate}</p>
                    <p className="text-xs text-muted">{g.status}</p>
                    {g.realBlocker ? <p className="text-xs text-amber-800 mt-1">Real blocker: {g.realBlocker}</p> : null}
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-border rounded-2xl p-6">
              <h2 className="text-sm font-bold mb-3">CI workflows in this repo ({data.workflows.length})</h2>
              <ul className="text-xs space-y-1">
                {data.workflows.map((w) => (
                  <li key={w.file} className="flex justify-between border-b border-border/30 pb-1">
                    <span className="font-mono">{w.file}</span>
                    <span className="text-muted">
                      {w.name ?? "—"} {w.gatedOnVar ? `· gated on vars.${w.gatedOnVar}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="bg-white border border-border rounded-2xl p-6">
              <h2 className="text-sm font-bold mb-2">Local gate chain</h2>
              <p className="text-sm">{data.ciGateChain}</p>
            </div>

            <div className="bg-white border border-border rounded-2xl p-6">
              <h2 className="text-sm font-bold mb-2">Authoritative 90-test registry</h2>
              <p className="text-sm text-muted mb-2">{data.authoritativeRegistry.note}</p>
              <ul className="text-xs space-y-1">
                {data.authoritativeRegistry.seeAlso.map((s) => (
                  <li key={s} className="font-mono">
                    {s}
                  </li>
                ))}
              </ul>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
