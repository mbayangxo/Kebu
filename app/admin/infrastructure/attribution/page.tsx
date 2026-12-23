"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Row = {
  businessId: string;
  publicKebuId: string;
  legalName: string;
  lifecycleStatus: string;
  websites: number;
  publishedWebsites: number;
  verifiedDomains: number;
  siteEvents7d: number;
};

type Response = { generatedAt: string; window: string; businesses: Row[]; notes: string[] };

export default function BusinessAttributionPage() {
  const [data, setData] = useState<Response | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/admin/infrastructure/attribution", { credentials: "include" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? "Could not load business attribution.");
        return;
      }
      setData(json);
    })();
  }, []);

  return (
    <div className="min-h-screen bg-warm-ivory">
      <div className="bg-deep-green text-ivory py-10 px-4">
        <div className="max-w-6xl mx-auto">
          <p className="text-gold text-xs font-semibold uppercase tracking-widest mb-2">Internal · Team only</p>
          <h1 className="font-display text-3xl font-bold">Business Attribution</h1>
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
            <div className="bg-white border border-border rounded-2xl p-6 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-muted border-b">
                    <th className="py-2 pr-4">Business</th>
                    <th className="py-2 pr-4">Kebu ID</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 pr-4">Websites</th>
                    <th className="py-2 pr-4">Published</th>
                    <th className="py-2 pr-4">Verified domains</th>
                    <th className="py-2">Site events (7d)</th>
                  </tr>
                </thead>
                <tbody>
                  {data.businesses.map((b) => (
                    <tr key={b.businessId} className="border-b border-border/40">
                      <td className="py-2 pr-4">{b.legalName}</td>
                      <td className="py-2 pr-4 font-mono text-xs">{b.publicKebuId}</td>
                      <td className="py-2 pr-4 text-xs capitalize">{b.lifecycleStatus}</td>
                      <td className="py-2 pr-4">{b.websites}</td>
                      <td className="py-2 pr-4">{b.publishedWebsites}</td>
                      <td className="py-2 pr-4">{b.verifiedDomains}</td>
                      <td className="py-2 font-bold">{b.siteEvents7d}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data.businesses.length === 0 ? <p className="text-sm text-muted mt-3">No businesses found.</p> : null}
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
