"use client";

import Link from "next/link";
import { useState } from "react";
import { AppShell } from "@/app/components/app-shell";
import { KEBU } from "@/lib/kebu-brand";
import { MY_SITES_HREF } from "@/lib/navigation/product-nav";
import { customDomainDnsTarget, normalizeHostname, validateCustomHostname } from "@/lib/create/dns-target";

export default function KebuDomainsPage() {
  const [query, setQuery] = useState("");
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<{
    hostname: string;
    available: boolean | null;
    message: string;
    price?: number;
    renewalPrice?: number;
    years?: number;
  } | null>(null);

  const canonicalCname = customDomainDnsTarget();

  async function checkDomain() {
    const hostname = normalizeHostname(query);
    const valid = validateCustomHostname(hostname);
    if (!valid.ok) {
      setResult({ hostname, available: null, message: valid.error });
      return;
    }
    setChecking(true);
    setResult(null);
    try {
      const res = await fetch("/api/kebu-domains/search", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hostname }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        available?: boolean;
        message?: string;
        hostname?: string;
        price?: number;
        renewalPrice?: number;
        years?: number;
      };
      setResult({
        hostname: data.hostname ?? hostname,
        available: typeof data.available === "boolean" ? data.available : null,
        price: data.price,
        renewalPrice: data.renewalPrice,
        years: data.years,
        message: data.message ?? "Could not check availability.",
      });
    } catch {
      setResult({ hostname, available: null, message: "Network error. Try again." });
    } finally {
      setChecking(false);
    }
  }

  return (
    <AppShell title="Kebu Domains">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-10">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.28em] mb-2" style={{ color: KEBU.orange }}>
            Kebu Domains
          </p>
          <h1 className="text-3xl font-bold mb-3" style={{ fontFamily: "var(--font-fraunces)" }}>
            Your domain, inside Kebu
          </h1>
          <p className="text-sm leading-relaxed" style={{ color: KEBU.muted }}>
            Check availability and registration and renewal prices. To connect a name you own, choose the site it belongs to.
          </p>
        </div>

        <section className="rounded-2xl p-6 bg-white border space-y-4" style={{ borderColor: KEBU.border }}>
          <h2 className="text-sm font-bold uppercase tracking-wider">Search a domain</h2>
          <form className="flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); if (!checking) void checkDomain(); }}>
            <input
              className="flex-1 rounded-xl px-4 py-3 text-sm"
              style={{ border: `1px solid ${KEBU.border}` }}
              aria-label="Domain name"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="maylecor.com"
              value={query}
              onChange={(e) => setQuery(e.target.value.toLowerCase())}
              disabled={checking}
            />
            <button
              type="submit"
              disabled={checking || !query.trim()}
              className="rounded-full px-6 py-3 text-xs font-bold uppercase text-white disabled:opacity-50"
              style={{ background: KEBU.orange }}
            >
              {checking ? "Checking…" : "Search"}
            </button>
          </form>
          {result ? (
            <div role="status" className="rounded-xl p-4 text-sm" style={{ background: KEBU.cream }}>
              <p className="font-bold">{result.hostname}</p>
              <p className="mt-2" style={{ color: KEBU.muted }}>
                {result.message}
              </p>
              {result.available === true && typeof result.price === "number" && (
                <p className="mt-3 font-semibold">
                  {new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(result.price)}
                  {" for "}{result.years ?? 1}{result.years && result.years > 1 ? " years" : " year"}
                  {typeof result.renewalPrice === "number" && (
                    <> · Renews at {new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(result.renewalPrice)}</>
                  )}
                </p>
              )}
              {result.available === true && <p className="mt-3 text-xs">Register the domain with a registrar, then connect it to a site. Prices can change before checkout.</p>}
              <Link href={MY_SITES_HREF} className="mt-3 inline-block font-bold underline" style={{ color: KEBU.orange }}>
                Choose a site to connect a domain
              </Link>
            </div>
          ) : null}
        </section>

        <section className="rounded-2xl p-6 bg-white border space-y-3" style={{ borderColor: KEBU.border }}>
          <h2 className="text-sm font-bold uppercase tracking-wider">Already own a domain?</h2>
          <p className="text-sm" style={{ color: KEBU.muted }}>
            Open <strong>My sites</strong> and select the website that should use this domain. The connection wizard will show the DNS records to add at your registrar.
          </p>
          <div className="rounded-xl p-4 font-mono text-sm" style={{ background: KEBU.black, color: KEBU.white }}>
            <p>
              <span style={{ color: KEBU.orange }}>www</span> CNAME → <strong>{canonicalCname}</strong>
            </p>
          </div>
          <p className="text-xs" style={{ color: KEBU.muted }}>
            Use the exact records shown for your domain. DNS and HTTPS status appear in the connection wizard.
          </p>
          <Link
            href={MY_SITES_HREF}
            className="inline-flex rounded-full px-6 py-3 text-xs font-bold uppercase text-white"
            style={{ background: KEBU.black }}
          >
            Go to My sites
          </Link>
        </section>
      </div>
    </AppShell>
  );
}
