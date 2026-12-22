/**
 * Country-registration page data — the resolution layer behind
 * `/register/[country]`.
 *
 * This module does not hold its own facts about any government agency. The
 * single source of truth for "which agency, which URL, which process" is
 * `lib/kebu-id/government-registration-links.ts` (and, for Senegal
 * specifically, the richer `lib/data/registration-guides.ts` that backs the
 * static `/register/senegal` page). This module only adds the thing those
 * files don't need for their existing consumers: a stable, readable URL
 * slug per country, and a single `resolve()` that accepts either an ISO
 * alpha-2 country code (the shape `business.country_code` is actually
 * stored in) or a human-readable country-name slug (the shape the existing
 * marketing pages hardcode, e.g. "senegal"), so one link-building helper
 * works everywhere a business's real country needs to become a URL.
 */

import {
  GOVERNMENT_REGISTRATION_LINKS,
  type GovernmentRegistrationLink,
} from "@/lib/kebu-id/government-registration-links";

export type CountryRegistrationPageData = GovernmentRegistrationLink & {
  /** URL-safe slug for this country's name, e.g. "cote-d-ivoire". Used by /register/[country]. */
  slug: string;
};

/**
 * Turn a country name into a stable, lowercase, hyphenated slug.
 * "Côte d'Ivoire" -> "cote-d-ivoire"; "Congo (DRC)" -> "congo-drc";
 * "São Tomé and Príncipe" -> "sao-tome-and-principe".
 */
export function slugifyCountryName(countryName: string): string {
  return countryName
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // strip diacritics (é, ô, ã, …)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const BY_CODE = new Map<string, CountryRegistrationPageData>();
const BY_SLUG = new Map<string, CountryRegistrationPageData>();

for (const link of Object.values(GOVERNMENT_REGISTRATION_LINKS)) {
  const entry: CountryRegistrationPageData = {
    ...link,
    slug: slugifyCountryName(link.countryName),
  };
  BY_CODE.set(entry.countryCode, entry);
  BY_SLUG.set(entry.slug, entry);
}

/**
 * Resolve a route param to its country-registration data. Accepts, in
 * order: an ISO alpha-2 country code (case-insensitive — this is the shape
 * `business.country_code` is stored in, so a caller can always build
 * `/register/${business.country_code}` without slugifying anything), or a
 * country-name slug (case-insensitive, e.g. "senegal", "cote-d-ivoire").
 * Returns null for anything that matches neither — never fabricates a row.
 */
export function resolveCountryRegistration(param: string | null | undefined): CountryRegistrationPageData | null {
  const raw = param?.trim();
  if (!raw) return null;
  const byCode = BY_CODE.get(raw.toUpperCase());
  if (byCode) return byCode;
  const bySlug = BY_SLUG.get(slugifyCountryName(raw));
  return bySlug ?? null;
}

/** Every country's registration page data, sorted alphabetically by name — for the /register picker. */
export function listCountryRegistrations(): CountryRegistrationPageData[] {
  return [...BY_CODE.values()].sort((a, b) => a.countryName.localeCompare(b.countryName));
}

/**
 * Build the right `/register/...` link for a business's real country code.
 * Falls back to the bare `/register` picker when the code is missing or
 * unrecognized, so a caller never has to special-case "no country yet" —
 * this is the one place that decision is made.
 */
export function getRegistrationRouteForCountryCode(countryCode: string | null | undefined): string {
  const entry = resolveCountryRegistration(countryCode);
  if (!entry) return "/register";
  // Senegal has its own richer, hand-built static page at this exact path —
  // keep using it rather than the generic dynamic page.
  return `/register/${entry.slug}`;
}
