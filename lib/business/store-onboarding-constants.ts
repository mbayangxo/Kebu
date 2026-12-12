/**
 * Shared form options for the two store-onboarding entry points
 * (/store/onboard — bring an existing store onto Kebu POS — and
 * /shop/sell — register to sell on the Kebu Shop Marketplace only).
 * Both call the same lib/business/store-onboarding.ts engine and must
 * offer exactly the same real, supported categories/regions — kept here
 * once instead of duplicated per page.
 */
export const STORE_ONBOARDING_CATEGORIES = [
  "agriculture",
  "fashion",
  "beauty",
  "food",
  "retail",
  "technology",
  "education",
  "services",
  "tourism",
  "construction",
  "manufacturing",
  "health",
  "other",
] as const;

// Senegal is the only country module this slice's registration wizard
// supports today (see lib/kebu-id/countries) — same real constraint, not a
// shortcut invented for this page.
export const STORE_ONBOARDING_REGIONS_SN = [
  "Dakar",
  "Thiès",
  "Diourbel",
  "Fatick",
  "Kaolack",
  "Kaffrine",
  "Kolda",
  "Louga",
  "Matam",
  "Saint-Louis",
  "Sédhiou",
  "Tambacounda",
  "Ziguinchor",
] as const;
