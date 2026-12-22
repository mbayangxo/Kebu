"use client";

import Link from "next/link";

const CONSOLES: { href: string; title: string; description: string; status: "GREEN" | "YELLOW" | "RED" }[] = [
  {
    href: "/admin/infrastructure/deployment",
    title: "Deployment Control",
    description: "Real freeze state read from scripts/deployment-freeze.json — the same file that controls Vercel's Ignored Build Step.",
    status: "GREEN",
  },
  {
    href: "/admin/infrastructure/requests",
    title: "Request Intelligence",
    description: "Attribution by website, business, endpoint path and AI action — built on existing logged signals, honest about what isn't yet attributable.",
    status: "YELLOW",
  },
  {
    href: "/admin/infrastructure/domains",
    title: "Domain Center",
    description: "Central domain registry (site_domains) with business/project ownership, DNS/SSL status. Domain transfer and redirects are not implemented.",
    status: "YELLOW",
  },
  {
    href: "/admin/infrastructure/database",
    title: "Database and Services",
    description: "Live connected Supabase project, core table reachability, migration counts, and the hosted-project roster (prod / JOKKO sandbox / paused QA).",
    status: "YELLOW",
  },
  {
    href: "/admin/infrastructure/qa",
    title: "QA and Release Center",
    description: "Parsed CI/QA workflow gates. Links to the authoritative 90-test registry rather than duplicating its numbers.",
    status: "YELLOW",
  },
  {
    href: "/admin/infrastructure/attribution",
    title: "Business Attribution",
    description: "Per-business rollup: websites, published sites, verified domains, 7-day site-analytics volume.",
    status: "GREEN",
  },
];

export default function InfrastructureOverviewPage() {
  return (
    <div className="min-h-screen bg-warm-ivory">
      <div className="bg-deep-green text-ivory py-10 px-4">
        <div className="max-w-6xl mx-auto">
          <p className="text-gold text-xs font-semibold uppercase tracking-widest mb-2">Internal · Team only</p>
          <h1 className="font-display text-3xl font-bold">Kebu Infrastructure</h1>
          <p className="text-ivory/70 text-sm mt-2 max-w-2xl">
            Owner-facing infrastructure/admin consoles, extending{" "}
            <Link href="/admin/record" className="underline">
              Kebu Record
            </Link>
            . Every number on these pages is read from a real table or a real file — nothing here is a mockup.
          </p>
          <div className="flex gap-4 mt-4 text-sm">
            <Link href="/admin/record" className="underline text-ivory/80">
              ← Kebu Record
            </Link>
          </div>
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-4 py-10 space-y-4">
        <p className="text-xs text-muted">
          Honest status key: <strong>GREEN</strong> = real, complete for its current scope · <strong>YELLOW</strong> =
          real but partial, with disclosed gaps on the page itself · <strong>RED</strong>/<strong>BLOCKED</strong> =
          not yet functional. No console here claims GREEN without real behavior behind it.
        </p>
        <div className="grid sm:grid-cols-2 gap-4">
          {CONSOLES.map((c) => (
            <Link
              key={c.href}
              href={c.href}
              className="block bg-white border border-border rounded-2xl p-6 hover:border-deep-green transition-colors"
            >
              <div className="flex items-center justify-between mb-2">
                <h2 className="font-display text-lg font-bold">{c.title}</h2>
                <span
                  className={`rounded-full text-[9px] font-bold uppercase px-2 py-0.5 ${
                    c.status === "GREEN" ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"
                  }`}
                >
                  {c.status}
                </span>
              </div>
              <p className="text-sm text-muted">{c.description}</p>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
