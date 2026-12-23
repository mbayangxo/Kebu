"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { OpportunityOsShell } from "@/app/components/opportunity/opportunity-os-shell";
import { OpportunityCard } from "@/app/components/opportunity-card";
import { Skeleton } from "@/app/components/kebu-skeleton";
import { KEBU } from "@/lib/kebu-brand";
import type { FundingType, Opportunity, Sector } from "@/lib/types";

const TYPES: FundingType[] = [
  "Grant",
  "Loan",
  "Accelerator",
  "Fellowship",
  "Investment",
  "Tender",
  "Government contract",
  "Training",
  "Procurement",
];

export default function OpportunityListingsPage() {
  const [listings, setListings] = useState<Opportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [type, setType] = useState<string>("");
  const [country, setCountry] = useState("");
  const [city, setCity] = useState("");
  const [town, setTown] = useState("");
  const [q, setQ] = useState("");
  const [diasporaOnly, setDiasporaOnly] = useState(false);
  // Yande Research — grounded only in whatever the current filters actually match.
  const [researchMessages, setResearchMessages] = useState<{ role: "user" | "assistant"; content: string }[]>([]);
  const [researchDraft, setResearchDraft] = useState("");
  const [researchBusy, setResearchBusy] = useState(false);
  const [researchError, setResearchError] = useState<string | null>(null);

  async function askYandeResearch() {
    const message = researchDraft.trim();
    if (!message || researchBusy) return;
    setResearchBusy(true);
    setResearchError(null);
    const history = researchMessages;
    setResearchMessages((prev) => [...prev, { role: "user", content: message }]);
    setResearchDraft("");
    try {
      const res = await fetch("/api/opportunity/yande-research", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          history,
          filters: {
            type: type || null,
            country: country.trim() || null,
            city: city.trim() || null,
            town: town.trim() || null,
            diaspora: diasporaOnly,
            q: q.trim() || null,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "Couldn't get a reply.");
      setResearchMessages((prev) => [...prev, { role: "assistant", content: String(data.reply ?? "") }]);
    } catch (cause) {
      setResearchError(cause instanceof Error ? cause.message : "Couldn't get a reply.");
      setResearchMessages((prev) => prev.slice(0, -1));
      setResearchDraft(message);
    } finally {
      setResearchBusy(false);
    }
  }

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (type) p.set("type", type);
    if (country.trim()) p.set("country", country.trim());
    if (city.trim()) p.set("city", city.trim());
    if (town.trim()) p.set("town", town.trim());
    if (q.trim()) p.set("q", q.trim());
    if (diasporaOnly) p.set("diaspora", "true");
    return p.toString();
  }, [type, country, city, town, q, diasporaOnly]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await fetch(`/api/opportunity/listings${query ? `?${query}` : ""}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(typeof data.error === "string" ? data.error : "Could not load listings.");
      setListings([]);
      setLoading(false);
      return;
    }
    setListings(Array.isArray(data.listings) ? data.listings : []);
    setLoading(false);
  }, [query]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <OpportunityOsShell
      title="Programs & listings"
      headline="Grants, loans, tenders, and programs"
      subhead="Real listings stored in Opportunity OS — always verify at the official source before you apply."
    >
      <div className="mb-8 flex flex-wrap gap-3 items-end">
        <label className="text-xs font-semibold uppercase tracking-wider" style={{ color: KEBU.muted }}>
          Type
          <select
            value={type}
            onChange={(e) => setType(e.target.value)}
            className="mt-1 block rounded-lg border border-border px-3 py-2 text-sm bg-white min-w-[140px]"
          >
            <option value="">All types</option>
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold uppercase tracking-wider" style={{ color: KEBU.muted }}>
          Country
          <input
            data-testid="filter-country"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            placeholder="Senegal, Ghana…"
            className="mt-1 block rounded-lg border border-border px-3 py-2 text-sm bg-white min-w-[160px]"
          />
        </label>
        <label className="text-xs font-semibold uppercase tracking-wider" style={{ color: KEBU.muted }}>
          City
          <input
            data-testid="filter-city"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="Dakar, Accra…"
            className="mt-1 block rounded-lg border border-border px-3 py-2 text-sm bg-white min-w-[140px]"
          />
        </label>
        <label className="text-xs font-semibold uppercase tracking-wider" style={{ color: KEBU.muted }}>
          Town
          <input
            data-testid="filter-town"
            value={town}
            onChange={(e) => setTown(e.target.value)}
            placeholder="Any town…"
            className="mt-1 block rounded-lg border border-border px-3 py-2 text-sm bg-white min-w-[140px]"
          />
        </label>
        <label className="text-xs font-semibold uppercase tracking-wider flex-1 min-w-[200px]" style={{ color: KEBU.muted }}>
          Search
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Title or keyword"
            className="mt-1 block w-full rounded-lg border border-border px-3 py-2 text-sm bg-white"
          />
        </label>
        <label className="flex items-center gap-2 text-sm pb-2" style={{ color: KEBU.muted }}>
          <input
            type="checkbox"
            checked={diasporaOnly}
            onChange={(e) => setDiasporaOnly(e.target.checked)}
          />
          Diaspora eligible
        </label>
      </div>
      {(city.trim() || town.trim()) && (
        <p className="mb-6 text-xs" style={{ color: KEBU.muted }}>
          Most programs are national or continental — only the few that are explicitly tied to one city or town will match a city/town filter.
        </p>
      )}

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="rounded-2xl p-5" style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}>
              <div className="flex gap-3 mb-3">
                <Skeleton width={48} height={48} radius={10} style={{ flexShrink: 0 }} />
                <div className="flex-1">
                  <Skeleton height={14} width="55%" style={{ marginBottom: 8 }} />
                  <Skeleton height={11} width="35%" />
                </div>
              </div>
              <Skeleton height={12} width="90%" style={{ marginBottom: 6 }} />
              <Skeleton height={12} width="70%" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-950">
          <p className="font-semibold mb-2">{error}</p>
          <p className="text-xs opacity-80">
            Could not load listings. Please try refreshing or contact support if this persists.
          </p>
        </div>
      ) : listings.length === 0 ? (
        <div className="rounded-2xl border border-border bg-white p-8 text-center">
          <p className="font-semibold mb-2">No listings yet</p>
          <p className="text-sm mb-4" style={{ color: KEBU.muted }}>
            Seed curated programs to Supabase, or adjust filters.
          </p>
          <Link href="/opportunity/countries" className="text-sm font-bold" style={{ color: KEBU.orange }}>
            Explore countries →
          </Link>
        </div>
      ) : (
        <ul className="grid md:grid-cols-2 gap-5">
          {listings.map((opp) => (
            <li key={opp.id}>
              <OpportunityCard opportunity={opp} />
            </li>
          ))}
        </ul>
      )}

      {!loading && !error ? (
        <div className="mt-8 rounded-2xl border p-5" style={{ borderColor: KEBU.border, background: "#FAF7F2" }}>
          <p className="text-[10px] font-bold uppercase tracking-[0.2em]" style={{ color: KEBU.orange }}>
            Yande Research
          </p>
          <h3 className="mt-1 text-base font-bold" style={{ fontFamily: "var(--font-fraunces)" }}>
            Ask about these listings
          </h3>
          <p className="mt-2 text-sm" style={{ color: KEBU.muted }}>
            Answers only from the real, sourced listings matching your current filters above — never a web search,
            never an invented grant. It always cites its real source.
          </p>
          {researchMessages.length > 0 && (
            <ul className="mt-3 space-y-2">
              {researchMessages.map((m, i) => (
                <li
                  key={i}
                  className="rounded-xl p-2.5 text-sm whitespace-pre-wrap"
                  style={{
                    background: "#fff",
                    border: `1px solid ${KEBU.border}`,
                    marginLeft: m.role === "user" ? "15%" : 0,
                    marginRight: m.role === "assistant" ? "15%" : 0,
                  }}
                >
                  {m.content}
                </li>
              ))}
              {researchBusy && <li className="text-xs" style={{ color: KEBU.muted }}>…</li>}
            </ul>
          )}
          {researchError && (
            <p role="alert" className="mt-2 text-xs" style={{ color: "#B91C1C" }}>
              {researchError}
            </p>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void askYandeResearch();
            }}
            className="mt-3 flex flex-wrap gap-2"
          >
            <input
              value={researchDraft}
              onChange={(e) => setResearchDraft(e.target.value)}
              placeholder="e.g. Which of these can a 25-year-old apply for?"
              disabled={researchBusy}
              className="min-w-[220px] flex-1 rounded-lg border px-3 py-2 text-sm"
              style={{ borderColor: KEBU.border }}
            />
            <button
              type="submit"
              disabled={researchBusy || !researchDraft.trim()}
              className="rounded-full px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              style={{ background: KEBU.orange }}
            >
              Ask
            </button>
          </form>
        </div>
      ) : null}

      <p className="mt-10 text-xs text-center" style={{ color: KEBU.muted }}>
        <Link href="/opportunity" className="font-semibold underline">
          ← Back to For you
        </Link>
        {" · "}
        <Link href="/opportunity/countries" className="font-semibold underline">
          Country Explorer
        </Link>
      </p>
    </OpportunityOsShell>
  );
}
