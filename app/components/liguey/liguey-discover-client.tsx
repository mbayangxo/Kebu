"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { KEBU } from "@/lib/kebu-brand";
import { LanguageBar } from "@/app/components/language-bar";
import { useLocale } from "@/app/components/locale-context";
import { ligueyT, employmentTypeLabel, locationTypeLabel, type LigueyKey } from "@/lib/liguey/liguey-i18n";

type Listing = {
  publicId: string; title: string; employmentType: string; locationType: string; location: string;
  countryCode: string | null; city: string; industry: string | null; payLabel: string; photoUrl: string; employerName: string;
};
type AvailableFilters = { countries: string[]; industries: string[] };

const fieldStyle = { borderColor: KEBU.borders.default } as const;

export function LigueyDiscoverClient() {
  const { lang } = useLocale();
  const t = (key: LigueyKey) => ligueyT(lang, key);
  const [listings, setListings] = useState<Listing[]>([]);
  const [availableFilters, setAvailableFilters] = useState<AvailableFilters>({ countries: [], industries: [] });
  const [country, setCountry] = useState("");
  const [city, setCity] = useState("");
  const [debouncedCity, setDebouncedCity] = useState("");
  const [industry, setIndustry] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedCity(city.trim()), 400);
    return () => clearTimeout(timer);
  }, [city]);

  useEffect(() => {
    let ignore = false;
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (country) params.set("country", country);
        if (debouncedCity) params.set("city", debouncedCity);
        if (industry) params.set("industry", industry);
        const res = await fetch("/api/public/liguey/listings" + (params.toString() ? `?${params.toString()}` : ""));
        const body = await res.json().catch(() => ({ listings: [] }));
        if (ignore) return;
        if (!res.ok) { setError(body.error ?? "Could not load open roles."); return; }
        setListings(body.listings ?? []);
        if (body.availableFilters) setAvailableFilters(body.availableFilters);
      } catch {
        if (!ignore) setError("Could not load open roles. Check your connection and try again.");
      } finally {
        if (!ignore) setLoading(false);
      }
    })();
    return () => { ignore = true; };
  }, [country, debouncedCity, industry]);

  return (
    <div className="mx-auto max-w-[760px] px-4 py-4 sm:px-6">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b pb-4" style={fieldStyle}>
        <div>
          <p className="text-[9px] font-semibold uppercase tracking-[.14em] text-black/30">{t("brand")}</p>
          <h1 className="mt-1 text-[26px] tracking-[-.04em]" style={{ fontFamily: "var(--font-fraunces)" }}>{t("discover_title")}</h1>
          <p className="mt-1 text-[10px]" style={{ color: KEBU.muted }}>{t("discover_intro")}</p>
        </div>
        <LanguageBar variant="builder" />
      </header>

      {error ? <div className="mt-4 rounded-[10px] border px-3 py-2 text-[10px]" style={{ borderColor: "#FFB3B3", color: "#B00020", background: "#FFF3F3" }}>{error}</div> : null}

      <section className="mt-4 flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-[9px] font-semibold uppercase tracking-[.1em]" style={{ color: KEBU.muted }}>{t("discover_filter_country")}</span>
          <select value={country} onChange={(e) => setCountry(e.target.value)} className="rounded-[8px] border px-2 py-1.5 text-[11px]" style={fieldStyle}>
            <option value="">{t("discover_filter_country_all")}</option>
            {availableFilters.countries.map((code) => <option key={code} value={code}>{code}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[9px] font-semibold uppercase tracking-[.1em]" style={{ color: KEBU.muted }}>{t("discover_filter_city")}</span>
          <input value={city} onChange={(e) => setCity(e.target.value)} placeholder={t("discover_filter_city_placeholder")}
            className="rounded-[8px] border px-2 py-1.5 text-[11px]" style={fieldStyle} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[9px] font-semibold uppercase tracking-[.1em]" style={{ color: KEBU.muted }}>{t("discover_filter_industry")}</span>
          <select value={industry} onChange={(e) => setIndustry(e.target.value)} className="rounded-[8px] border px-2 py-1.5 text-[11px]" style={fieldStyle}>
            <option value="">{t("discover_filter_industry_all")}</option>
            {availableFilters.industries.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
      </section>

      <section className="mt-4 space-y-2">
        {loading ? (
          <p className="text-[10px]" style={{ color: KEBU.faint }}>{t("discover_loading")}</p>
        ) : listings.length === 0 ? (
          <p className="text-[10px]" style={{ color: KEBU.faint }}>{t("discover_empty")}</p>
        ) : (
          listings.map((listing) => (
            <Link key={listing.publicId} href={`/j/${listing.publicId}`} className="flex items-center gap-3 rounded-[12px] border p-3 hover:bg-black/[.02]" style={fieldStyle}>
              {listing.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={listing.photoUrl} alt="" className="h-11 w-11 shrink-0 rounded-[8px] object-cover" />
              ) : null}
              <div className="min-w-0">
                <p className="text-[12px] font-black">{listing.title}</p>
                <p className="mt-0.5 text-[9px]" style={{ color: KEBU.faint }}>
                  {listing.employerName} · {employmentTypeLabel(listing.employmentType, lang)} · {locationTypeLabel(listing.locationType, lang)}
                  {listing.city ? ` · ${listing.city}` : ""}{listing.countryCode ? ` · ${listing.countryCode}` : ""}
                  {listing.location ? ` · ${listing.location}` : ""}{listing.industry ? ` · ${listing.industry}` : ""}{listing.payLabel ? ` · ${listing.payLabel}` : ""}
                </p>
              </div>
            </Link>
          ))
        )}
      </section>
    </div>
  );
}
