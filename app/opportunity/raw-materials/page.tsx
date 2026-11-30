"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { OpportunityOsShell } from "@/app/components/opportunity/opportunity-os-shell";
import { KEBU } from "@/lib/kebu-brand";
import {
  listRawMaterialsCountries,
  getCountryRawMaterials,
  searchRawMaterials,
  EXTRACTION_STATS,
  DISTRIBUTION_PLAYBOOKS,
} from "@/lib/opportunity/raw-materials";

function SectionCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl p-5 mb-5" style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}>
      <h3 className="text-base font-bold mb-1" style={{ color: KEBU.black }}>{title}</h3>
      {subtitle && <p className="text-xs mb-4" style={{ color: KEBU.muted }}>{subtitle}</p>}
      {children}
    </section>
  );
}

function Pill({ children }: { children: React.ReactNode }) {
  return (
    <span
      className="inline-flex text-[10px] font-semibold px-2.5 py-0.5 rounded-full mr-1.5 mb-1.5"
      style={{ background: KEBU.cream, color: KEBU.muted }}
    >
      {children}
    </span>
  );
}

export default function RawMaterialsPage() {
  const countries = useMemo(() => listRawMaterialsCountries(), []);
  const [country, setCountry] = useState<string>("Senegal");
  const [query, setQuery] = useState("");

  const bundle = useMemo(() => getCountryRawMaterials(country), [country]);
  const searchHits = useMemo(() => (query.trim() ? searchRawMaterials(query) : []), [query]);

  const isSearching = query.trim().length > 0;

  return (
    <OpportunityOsShell
      title="Raw materials & business ideas"
      headline="What's actually here — and what you can build with it"
      subhead="Real resources, real extraction stories, real market gaps and real business ideas, country by country. Named companies, real numbers, no guessing."
    >
      <div className="mb-6">
        <label className="text-xs font-semibold uppercase tracking-wider block mb-1" style={{ color: KEBU.muted }}>
          Search raw materials, business ideas, sectors
        </label>
        <input
          data-testid="raw-materials-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="e.g. cocoa, shea, fish waste, solar…"
          className="w-full rounded-lg border px-4 py-3 text-sm bg-white"
          style={{ borderColor: KEBU.border }}
        />
      </div>

      {isSearching ? (
        <div data-testid="raw-materials-search-results">
          <p className="text-xs font-semibold uppercase tracking-wider mb-3" style={{ color: KEBU.muted }}>
            {searchHits.length} match{searchHits.length === 1 ? "" : "es"} for &ldquo;{query.trim()}&rdquo;
          </p>
          {searchHits.length === 0 ? (
            <div className="rounded-2xl border border-border bg-white p-8 text-center">
              <p className="font-semibold mb-1">No match in the real dataset</p>
              <p className="text-sm" style={{ color: KEBU.muted }}>
                We only show sourced content — nothing is invented to fill a search. Try a different term, or browse by country below.
              </p>
            </div>
          ) : (
            <ul className="grid md:grid-cols-2 gap-3">
              {searchHits.map((hit, i) => (
                <li key={`${hit.country}-${hit.kind}-${hit.title}-${i}`}>
                  <button
                    onClick={() => {
                      setCountry(hit.country);
                      setQuery("");
                    }}
                    className="w-full text-left rounded-2xl p-4"
                    style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}
                  >
                    <Pill>{hit.country}</Pill>
                    <Pill>{hit.kind.replace("_", " ")}</Pill>
                    <p className="text-sm font-semibold mt-2 mb-1" style={{ color: KEBU.black }}>{hit.title}</p>
                    <p className="text-xs line-clamp-2" style={{ color: KEBU.muted }}>{hit.detail}</p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2 mb-6" data-testid="raw-materials-country-chips">
            {countries.map((c) => (
              <button
                key={c.country}
                data-testid={`country-chip-${c.country}`}
                onClick={() => setCountry(c.country)}
                className="text-sm font-semibold px-4 py-2 rounded-full border transition-colors"
                style={
                  country === c.country
                    ? { background: KEBU.black, color: KEBU.white, borderColor: KEBU.black }
                    : { background: KEBU.white, color: KEBU.black, borderColor: KEBU.border }
                }
              >
                {c.country}
                {!c.hasDeepProfile && <span style={{ opacity: 0.5 }}> ·</span>}
              </button>
            ))}
          </div>

          <div data-testid="raw-materials-country-bundle">
            {bundle.deepProfile ? (
              <>
                <SectionCard title={bundle.deepProfile.tagline}>
                  <p className="text-sm leading-relaxed mb-4" style={{ color: KEBU.black }}>{bundle.deepProfile.opening}</p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {bundle.deepProfile.quick_facts.map((f) => (
                      <div key={f.label}>
                        <p className="text-[10px] uppercase tracking-wide" style={{ color: KEBU.faint }}>{f.label}</p>
                        <p className="text-sm font-semibold" style={{ color: KEBU.black }}>{f.value}</p>
                      </div>
                    ))}
                  </div>
                </SectionCard>

                <SectionCard title="Raw materials & resources" subtitle="What's actually here, who's taking the value, and what you could build instead.">
                  <div className="space-y-4">
                    {bundle.deepProfile.resources.map((r) => (
                      <div key={r.name} className="rounded-xl p-4" style={{ background: KEBU.cream }}>
                        <p className="text-sm font-bold mb-1" style={{ color: KEBU.black }}>{r.name}</p>
                        <p className="text-xs leading-relaxed mb-2" style={{ color: KEBU.muted }}>{r.the_gap}</p>
                        <div className="space-y-1.5">
                          {r.businesses.map((b) => (
                            <div key={b.name} className="text-xs">
                              <span className="font-semibold" style={{ color: KEBU.black }}>{b.name}</span>
                              <span style={{ color: KEBU.faint }}> · {b.cost}</span>
                              <p style={{ color: KEBU.muted }}>{b.description}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </SectionCard>

                {bundle.deepProfile.foreign_extraction.length > 0 && (
                  <SectionCard title="Who's extracting the value" subtitle="Named companies, what they take, and what you can do about it.">
                    <div className="space-y-3">
                      {bundle.deepProfile.foreign_extraction.map((f) => (
                        <div key={f.sector + f.company} className="text-xs">
                          <p className="font-semibold" style={{ color: KEBU.black }}>{f.sector} — {f.company}</p>
                          <p style={{ color: KEBU.muted }}>{f.what_they_do}</p>
                          <p className="mt-1" style={{ color: "#059669" }}>→ {f.what_you_can_do}</p>
                        </div>
                      ))}
                    </div>
                  </SectionCard>
                )}
              </>
            ) : (
              <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 mb-5 text-sm text-amber-950">
                We don&apos;t have a full country deep-profile for {bundle.country} yet — showing the real content we do have below (market gaps, trade data, sectors) rather than inventing a profile.
              </div>
            )}

            {bundle.marketGaps.length > 0 && (
              <SectionCard title="Business ideas — what's imported that could be made here" subtitle="Real market gaps with buyers, export channels and real starting capital.">
                <div className="space-y-4">
                  {bundle.marketGaps.map((g) => (
                    <div key={g.imported} className="rounded-xl p-4" style={{ background: KEBU.cream }}>
                      <p className="text-sm font-bold mb-1" style={{ color: KEBU.black }}>{g.imported}</p>
                      <p className="text-xs mb-2" style={{ color: KEBU.muted }}>{g.local_advantage}</p>
                      <div className="flex flex-wrap">{g.product_ideas.map((p) => <Pill key={p}>{p}</Pill>)}</div>
                      <p className="text-xs mt-2" style={{ color: KEBU.faint }}>
                        Starting capital: <span style={{ color: KEBU.black }}>{g.starting_capital}</span>
                        {g.government_program && <> · Program: <span style={{ color: KEBU.black }}>{g.government_program}</span></>}
                      </p>
                    </div>
                  ))}
                </div>
              </SectionCard>
            )}

            {bundle.tradeProfile && (
              <SectionCard title="Import dependency — what this country buys that it could grow or make" subtitle={bundle.tradeProfile.import_dependency_summary}>
                <div className="grid sm:grid-cols-2 gap-3 mb-3">
                  <div>
                    <p className="text-[10px] uppercase tracking-wide" style={{ color: KEBU.faint }}>Total imports</p>
                    <p className="text-sm font-semibold">{bundle.tradeProfile.total_imports_usd}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wide" style={{ color: KEBU.faint }}>Total exports</p>
                    <p className="text-sm font-semibold">{bundle.tradeProfile.total_exports_usd}</p>
                  </div>
                </div>
                <div className="space-y-3">
                  {bundle.tradeProfile.what_we_import_that_we_shouldnt.map((item) => (
                    <div key={item.product} className="text-xs">
                      <p className="font-semibold" style={{ color: KEBU.black }}>{item.product} — {item.annual_import_value}</p>
                      <p style={{ color: KEBU.muted }}>{item.why_absurd}</p>
                      <p style={{ color: "#059669" }}>→ {item.opportunity}</p>
                    </div>
                  ))}
                </div>
              </SectionCard>
            )}

            {bundle.relevantSectors.length > 0 && (
              <SectionCard title="Sectors most relevant here" subtitle="Who dominates globally, who's cracked it as an African, and the cheap way to start.">
                <div className="space-y-3">
                  {bundle.relevantSectors.map((s) => (
                    <div key={s.sector} className="text-xs">
                      <p className="font-semibold" style={{ color: KEBU.black }}>{s.icon} {s.sector}</p>
                      <p style={{ color: KEBU.muted }}>{s.tagline}</p>
                      <p className="mt-1" style={{ color: KEBU.faint }}>Market size: <span style={{ color: KEBU.black }}>{s.market_size}</span></p>
                    </div>
                  ))}
                </div>
              </SectionCard>
            )}

            {bundle.businessGuide && (
              <SectionCard title="Starting a business here" subtitle={bundle.businessGuide.easeOfBusiness.note}>
                <p className="text-xs mb-3" style={{ color: KEBU.muted }}>
                  Ease of business score: <span className="font-semibold" style={{ color: KEBU.black }}>{bundle.businessGuide.easeOfBusiness.score}/100</span> — {bundle.businessGuide.easeOfBusiness.rank}
                </p>
                <div className="space-y-2">
                  {bundle.businessGuide.registrationSteps.map((s) => (
                    <div key={s.step} className="text-xs">
                      <span className="font-semibold" style={{ color: KEBU.black }}>{s.step}. {s.action}</span>
                      <span style={{ color: KEBU.faint }}> — {s.timeline}, {s.cost}</span>
                    </div>
                  ))}
                </div>
              </SectionCard>
            )}

            {bundle.procurementExamples.length > 0 && (
              <SectionCard title="Government procurement happening now">
                <div className="flex flex-wrap gap-3">
                  {bundle.procurementExamples.map((p) => (
                    <div key={p.contract} className="text-xs rounded-xl px-3 py-2" style={{ background: KEBU.cream }}>
                      <span>{p.flag} </span>
                      <span className="font-semibold" style={{ color: KEBU.black }}>{p.contract}</span>
                      <span style={{ color: KEBU.faint }}> — {p.value}</span>
                    </div>
                  ))}
                </div>
              </SectionCard>
            )}

            {bundle.extractionStories.length > 0 && (
              <SectionCard title="The extraction story that involves this country" subtitle="Who profits from this country's raw materials globally — and the reversal already underway.">
                <div className="space-y-4">
                  {bundle.extractionStories.map((s) => (
                    <div key={s.id}>
                      <p className="text-sm font-bold mb-1" style={{ color: KEBU.black }}>{s.name}</p>
                      <p className="text-xs mb-2" style={{ color: KEBU.muted }}>{s.tagline}</p>
                      <p className="text-xs" style={{ color: "#059669" }}>→ {s.the_reversal}</p>
                    </div>
                  ))}
                </div>
              </SectionCard>
            )}

            {(bundle.creativeProducts.length > 0 || bundle.wasteOpportunities.length > 0) && (
              <SectionCard title="Less obvious products from the same raw material">
                <div className="space-y-4">
                  {bundle.creativeProducts.map((cp) => (
                    <div key={cp.raw_material}>
                      <p className="text-sm font-bold mb-1" style={{ color: KEBU.black }}>{cp.raw_material}</p>
                      <div className="flex flex-wrap">{cp.surprising_products.map((p) => <Pill key={p.name}>{p.name} · {p.difficulty}</Pill>)}</div>
                    </div>
                  ))}
                  {bundle.wasteOpportunities.map((w) => (
                    <div key={w.waste_stream}>
                      <p className="text-sm font-bold mb-1" style={{ color: KEBU.black }}>{w.waste_stream} (waste stream)</p>
                      <p className="text-xs mb-1" style={{ color: KEBU.muted }}>{w.african_context}</p>
                      <div className="flex flex-wrap">{w.products.map((p) => <Pill key={p.name}>{p.name}</Pill>)}</div>
                    </div>
                  ))}
                </div>
              </SectionCard>
            )}
          </div>

          <details className="rounded-2xl p-5 mb-5" style={{ background: KEBU.white, border: `1px solid ${KEBU.border}` }}>
            <summary className="text-sm font-bold cursor-pointer" style={{ color: KEBU.black }}>
              Pan-Africa reference — extraction stats &amp; distribution playbooks (not tied to one country)
            </summary>
            <div className="mt-4 space-y-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: KEBU.muted }}>Who profits from Africa&apos;s commodities</p>
                <div className="grid sm:grid-cols-2 gap-3">
                  {EXTRACTION_STATS.map((e) => (
                    <div key={e.commodity} className="text-xs rounded-xl p-3" style={{ background: KEBU.cream }}>
                      <p className="font-semibold" style={{ color: KEBU.black }}>{e.commodity}</p>
                      <p style={{ color: KEBU.muted }}>{e.africa_produces} · Africa earns {e.africa_earns}</p>
                      <p style={{ color: KEBU.faint }}>{e.who_profits}</p>
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider mb-2" style={{ color: KEBU.muted }}>How to actually sell what you make</p>
                <div className="flex flex-wrap gap-2">
                  {DISTRIBUTION_PLAYBOOKS.map((d) => (
                    <div key={d.channel} className="text-xs rounded-xl px-3 py-2" style={{ background: KEBU.cream }}>
                      <span>{d.icon} </span>
                      <span className="font-semibold" style={{ color: KEBU.black }}>{d.channel}</span>
                      <span style={{ color: KEBU.faint }}> — {d.margin}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </details>
        </>
      )}

      <p className="mt-10 text-xs text-center" style={{ color: KEBU.muted }}>
        <Link href="/opportunity" className="font-semibold underline">← Back to For you</Link>
        {" · "}
        <Link href="/opportunity/countries" className="font-semibold underline">Country Explorer</Link>
      </p>
    </OpportunityOsShell>
  );
}
