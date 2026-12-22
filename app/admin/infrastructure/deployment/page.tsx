"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type FreezeState = {
  frozen: boolean;
  reason: string | null;
  since: string | null;
  reauthorizeAfter: string | null;
  scope: string | null;
  manualDeploysAllowed: boolean;
  note: string | null;
  configError: string | null;
};

type Response = {
  generatedAt: string;
  freeze: FreezeState;
  vercelProjectConfigured: boolean;
  notes: string[];
};

export default function DeploymentControlPage() {
  const [data, setData] = useState<Response | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/admin/infrastructure/deployment", { credentials: "include" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? "Could not load deployment state.");
        return;
      }
      setData(json);
    })();
  }, []);

  return (
    <div className="min-h-screen bg-warm-ivory">
      <div className="bg-deep-green text-ivory py-10 px-4">
        <div className="max-w-4xl mx-auto">
          <p className="text-gold text-xs font-semibold uppercase tracking-widest mb-2">Internal · Team only</p>
          <h1 className="font-display text-3xl font-bold">Deployment Control</h1>
          <Link href="/admin/infrastructure" className="inline-block mt-2 underline text-ivory/80 text-sm">
            ← Kebu Infrastructure
          </Link>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 py-10 space-y-6">
        {error ? <p className="text-red-700">{error}</p> : null}
        {!data && !error ? <p className="text-muted">Loading…</p> : null}
        {data ? (
          <>
            <div
              className={`rounded-2xl p-6 border ${data.freeze.frozen ? "bg-amber-50 border-amber-300" : "bg-emerald-50 border-emerald-300"}`}
            >
              <p className="font-display text-2xl font-bold mb-1">
                {data.freeze.frozen ? "Automatic deployments are FROZEN" : "Automatic deployments are ENABLED"}
              </p>
              <p className="text-sm">{data.freeze.reason}</p>
              {data.freeze.since ? (
                <p className="text-xs text-muted mt-2">
                  Since {new Date(data.freeze.since).toLocaleString()}
                  {data.freeze.reauthorizeAfter
                    ? ` · owner planned re-authorization around ${new Date(data.freeze.reauthorizeAfter).toLocaleDateString()}`
                    : ""}
                </p>
              ) : null}
              <p className="text-xs text-muted mt-1">
                Manual deploys: {data.freeze.manualDeploysAllowed ? "allowed on demand" : "also blocked"} · Scope:{" "}
                {data.freeze.scope ?? "unspecified"}
              </p>
              {data.freeze.configError ? (
                <p className="text-xs text-red-700 mt-2">Config read error: {data.freeze.configError}</p>
              ) : null}
            </div>

            <div className="bg-white border border-border rounded-2xl p-6">
              <h2 className="font-bold mb-2 text-sm">What controls this</h2>
              <p className="text-sm text-muted">{data.freeze.note}</p>
              <p className="text-sm mt-2">
                Vercel project credentials configured in this environment:{" "}
                <strong>{data.vercelProjectConfigured ? "yes" : "no"}</strong>
              </p>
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
