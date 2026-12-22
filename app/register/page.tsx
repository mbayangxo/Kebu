import { Nav } from "@/app/components/nav";
import { listCountryRegistrations } from "@/lib/register/country-registration-data";
import { KEBU } from "@/lib/kebu-brand";
import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Register a Business — Kebu",
  description: "Find the real, official government business-registration portal for your country.",
};

export default function RegisterCountryPickerPage() {
  const countries = listCountryRegistrations();
  const verifiedCount = countries.filter((c) => c.verified).length;

  return (
    <div className="min-h-screen" style={{ background: KEBU.surface.app }}>
      <Nav />

      <main className="max-w-2xl mx-auto px-4 sm:px-6 py-10">
        <p
          className="text-[10px] font-bold uppercase tracking-[0.2em] mb-3"
          style={{ color: KEBU.orange }}
        >
          Business registration
        </p>
        <h1 className="text-3xl font-bold mb-3" style={{ color: KEBU.black }}>
          Register a business
        </h1>
        <p className="text-sm leading-relaxed mb-8" style={{ color: KEBU.muted }}>
          Pick your country to find the real government agency and official portal for
          formally registering your business. Kebu doesn&apos;t file this for you — it&apos;s a
          real government process — but we&apos;ll point you to the right place.{" "}
          {verifiedCount} of {countries.length} countries have a confirmed official link so
          far; the rest are marked honestly while we keep verifying.
        </p>

        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {countries.map((entry) => (
            <li key={entry.countryCode}>
              <Link
                href={`/register/${entry.slug}`}
                className="flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-sm font-semibold transition-colors"
                style={{
                  background: KEBU.white,
                  border: `1px solid ${KEBU.border}`,
                  color: KEBU.black,
                }}
              >
                <span>{entry.countryName}</span>
                {entry.verified ? (
                  <span
                    className="text-[10px] font-bold px-2 py-0.5 rounded-full flex-shrink-0"
                    style={{ background: "#E7F6EC", color: "#1E7A3C" }}
                  >
                    Verified link
                  </span>
                ) : (
                  <span
                    className="text-[10px] font-semibold px-2 py-0.5 rounded-full flex-shrink-0"
                    style={{ background: KEBU.cream, color: KEBU.faint }}
                  >
                    Not yet verified
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
