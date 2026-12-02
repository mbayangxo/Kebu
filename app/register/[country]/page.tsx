import { Nav } from "@/app/components/nav";
import {
  listCountryRegistrations,
  resolveCountryRegistration,
} from "@/lib/register/country-registration-data";
import { KEBU } from "@/lib/kebu-brand";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";

export function generateStaticParams() {
  // "senegal" is excluded: app/register/senegal/page.tsx is a static route
  // at that exact literal path with its own richer, hand-built content, and
  // Next.js would otherwise try to statically generate this dynamic page
  // for the same path too.
  return listCountryRegistrations()
    .filter((entry) => entry.slug !== "senegal")
    .map((entry) => ({ country: entry.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ country: string }>;
}): Promise<Metadata> {
  const { country } = await params;
  const entry = resolveCountryRegistration(country);
  if (!entry) return {};
  return {
    title: `Register a Business in ${entry.countryName} — Kebu`,
    description: entry.verified
      ? `The real, verified government portal for registering a business in ${entry.countryName} — ${entry.authorityName}.`
      : `Kebu hasn't yet confirmed an official business-registration portal for ${entry.countryName}.`,
  };
}

export default async function CountryRegistrationPage({
  params,
}: {
  params: Promise<{ country: string }>;
}) {
  const { country } = await params;
  const entry = resolveCountryRegistration(country);
  if (!entry) notFound();

  let hostname: string | null = null;
  if (entry.url) {
    try {
      hostname = new URL(entry.url).hostname;
    } catch {
      hostname = null;
    }
  }

  return (
    <div className="min-h-screen" style={{ background: KEBU.surface.app }}>
      <Nav />

      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-10">
        {/* Breadcrumb */}
        <div className="flex items-center gap-2 text-xs mb-6" style={{ color: KEBU.faint }}>
          <Link href="/register" className="hover:underline" style={{ color: KEBU.muted }}>
            All countries
          </Link>
          <span>/</span>
          <span style={{ color: KEBU.black }}>{entry.countryName}</span>
        </div>

        {/* Hero */}
        <div className="mb-8">
          <p
            className="text-[10px] font-bold uppercase tracking-[0.2em] mb-3"
            style={{ color: KEBU.orange }}
          >
            Business registration · {entry.countryName}
          </p>
          <h1 className="text-3xl font-bold mb-3" style={{ color: KEBU.black }}>
            Register a Business in {entry.countryName}
          </h1>
          <p className="text-sm leading-relaxed" style={{ color: KEBU.muted }}>
            Kebu doesn&apos;t file legal business registration with any government — tax ID,
            trade register, and articles of incorporation are a real government function,
            completed directly with your government. This page points you to the right place
            for {entry.countryName}.
          </p>
        </div>

        {entry.verified && entry.url ? (
          <section
            className="rounded-2xl p-6 mb-6"
            style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}
          >
            <h2 className="text-xs font-bold uppercase tracking-wider mb-3" style={{ color: KEBU.black }}>
              Official registration authority
            </h2>
            <p className="text-base font-bold mb-3" style={{ color: KEBU.black }}>
              {entry.authorityName}
            </p>
            {entry.processSummary && (
              <p className="text-sm leading-relaxed mb-4" style={{ color: KEBU.muted }}>
                {entry.processSummary}
              </p>
            )}
            <a
              href={entry.url}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex items-center gap-2 rounded-full px-5 py-3 text-xs font-bold uppercase tracking-wider"
              style={{ background: KEBU.orange, color: KEBU.black }}
            >
              Register with {entry.authorityName}
              <span aria-hidden>→</span>
            </a>
            {hostname && (
              <p className="mt-3 text-[11px]" style={{ color: KEBU.faint }}>
                Opens {hostname} in a new tab — an outbound link to the government&apos;s own
                site, not a Kebu page. Kebu points you to the right place; you complete
                registration directly with {entry.authorityName}.
              </p>
            )}
            <p className="mt-4 text-[10px]" style={{ color: KEBU.faint }}>
              Last verified: {new Date(entry.verifiedOn).toLocaleDateString("en-US", { month: "long", year: "numeric" })}
            </p>
          </section>
        ) : (
          <section
            className="rounded-2xl p-6 mb-6"
            style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}
          >
            <h2 className="text-xs font-bold uppercase tracking-wider mb-3" style={{ color: KEBU.black }}>
              Verified information not yet available
            </h2>
            <p className="text-sm leading-relaxed mb-3" style={{ color: KEBU.muted }}>
              We haven&apos;t yet confirmed an official online portal for{" "}
              <strong style={{ color: KEBU.black }}>{entry.countryName}</strong>
              {entry.authorityName ? ` (${entry.authorityName})` : ""}.
            </p>
            <p className="text-sm leading-relaxed" style={{ color: KEBU.muted }}>
              Rather than link you to a guess, we&apos;d rather say so plainly: ask at your
              local chamber of commerce, business registry office, or tax office for the
              right place to register. We&apos;ll add the verified link here as soon as we
              can confirm one from an official source.
            </p>
          </section>
        )}

        <Link
          href="/register"
          className="text-xs font-semibold hover:underline"
          style={{ color: KEBU.muted }}
        >
          ← Browse all 54 countries
        </Link>
      </main>
    </div>
  );
}
