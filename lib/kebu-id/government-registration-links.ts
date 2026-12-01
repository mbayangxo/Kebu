/**
 * Government business-registration portal links — by country.
 *
 * Kebu does NOT register businesses with any government. Legal business
 * registration (tax ID, trade register, articles of incorporation, etc.)
 * is a real government function, performed on the government's own site.
 * This module only points founders to the correct official portal for
 * their country, scoped by the country they already entered in the Kebu
 * registration wizard.
 *
 * HARD RULE: every `url` below was verified by live web search against a
 * named, citable source (a government domain itself, or at minimum two
 * independent non-Kebu sources naming the same domain). A country with no
 * confirmed official portal is marked `verified: false` and carries `url:
 * null` — never a guessed or "plausible-looking" link. See
 * docs/product/KEBU-GOVERNMENT-REGISTRATION-LINKS.md for the full
 * verification log (source + date for every row) before changing this file.
 *
 * Re-verify entries periodically — government portals move. Each row
 * carries `verifiedOn` (ISO date) so staleness is visible at a glance.
 */

export type GovernmentRegistrationLink = {
  /** ISO 3166-1 alpha-2 country code, uppercase. */
  countryCode: string;
  countryName: string;
  /** The real authority's name, in the language a founder would recognize. */
  authorityName: string;
  /** Official portal URL. Null when not yet verified — never fabricate one. */
  url: string | null;
  verified: boolean;
  /** ISO date this entry was last checked against a live search. */
  verifiedOn: string;
  /** What confirmed it, or why it couldn't be confirmed. Shown nowhere in the UI copy verbatim — kept here for audit. */
  sourceNote: string;
  /**
   * Registration is nationally administered for this country (true for
   * every entry below). Kept as a field, not assumed, so a future
   * genuinely sub-national country (e.g. one where the authority differs
   * by city/region) can be added without reshaping the type.
   */
  subNational: false;
};

const VERIFIED_ON = "2026-11-29";

export const GOVERNMENT_REGISTRATION_LINKS: Record<string, GovernmentRegistrationLink> = {
  SN: {
    countryCode: "SN",
    countryName: "Senegal",
    authorityName: "APIX (Agence de Promotion des Investissements et des Grands Travaux)",
    url: "https://www.investinsenegal.com",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "APIX's own contact listing on senegal.eregulations.org (the UN/World-Bank-affiliated official-procedures registry for Senegal) names investinsenegal.com as its site.",
    subNational: false,
  },
  NG: {
    countryCode: "NG",
    countryName: "Nigeria",
    authorityName: "Corporate Affairs Commission (CAC)",
    url: "https://www.cac.gov.ng",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "cac.gov.ng is the CAC's own domain, confirmed directly in search results.",
    subNational: false,
  },
  GH: {
    countryCode: "GH",
    countryName: "Ghana",
    authorityName: "Office of the Registrar of Companies (ORC)",
    url: "https://orc.gov.gh",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "orc.gov.gh is the ORC's own domain, confirmed directly in search results.",
    subNational: false,
  },
  KE: {
    countryCode: "KE",
    countryName: "Kenya",
    authorityName: "Business Registration Service (BRS) via eCitizen",
    url: "https://brs.go.ke",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "brs.go.ke is BRS's own domain, confirmed directly. Online filing runs through brsv2.ecitizen.go.ke, per BRS's own FAQ.",
    subNational: false,
  },
  TZ: {
    countryCode: "TZ",
    countryName: "Tanzania",
    authorityName: "Business Registrations and Licensing Agency (BRELA)",
    url: "https://www.brela.go.tz",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "Tanzania's National Business Portal (business.go.tz, confirmed directly) points founders to BRELA; online registrations run through BRELA's Online Registration System at ors.brela.go.tz.",
    subNational: false,
  },
  UG: {
    countryCode: "UG",
    countryName: "Uganda",
    authorityName: "Uganda Registration Services Bureau (URSB)",
    url: "https://ursb.go.ug",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "ursb.go.ug is URSB's own domain, confirmed directly in search results.",
    subNational: false,
  },
  RW: {
    countryCode: "RW",
    countryName: "Rwanda",
    authorityName: "Rwanda Development Board (RDB)",
    url: "https://rdb.rw",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "rdb.rw is RDB's own domain, confirmed directly. Online company registration runs through org.rdb.rw per RDB's own investment pages.",
    subNational: false,
  },
  ET: {
    countryCode: "ET",
    countryName: "Ethiopia",
    authorityName: "Ministry of Trade and Regional Integration (MoTRI)",
    url: "https://motri.gov.et",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "motri.gov.et is MoTRI's own domain, confirmed directly, with a live commercial-registration service page.",
    subNational: false,
  },
  CI: {
    countryCode: "CI",
    countryName: "Côte d'Ivoire",
    authorityName: "CEPICI (Centre de Promotion des Investissements en Côte d'Ivoire)",
    url: "https://www.cepici.gouv.ci",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "cepici.gouv.ci is CEPICI's own domain, confirmed directly via multiple documents hosted on it and the government's servicepublic.gouv.ci portal.",
    subNational: false,
  },
  ML: {
    countryCode: "ML",
    countryName: "Mali",
    authorityName: "API-Mali (Agence pour la Promotion des Investissements au Mali)",
    url: "https://apimali.gov.ml",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "apimali.gov.ml is API-Mali's own domain, confirmed directly (its 2025 presentation PDF is hosted there).",
    subNational: false,
  },
  BF: {
    countryCode: "BF",
    countryName: "Burkina Faso",
    authorityName: "Maison de l'Entreprise du Burkina Faso (MEBF) / CEFORE",
    url: "https://www.me.bf",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "me.bf is MEBF's own domain, confirmed directly via several official documents hosted on it. MEBF runs the CEFORE one-stop shops.",
    subNational: false,
  },
  BJ: {
    countryCode: "BJ",
    countryName: "Benin",
    authorityName: "APIEx (Agence de Promotion des Investissements et des Exportations)",
    url: "https://monentreprise.bj",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "monentreprise.bj is APIEx's registration platform, confirmed directly (its practical guide PDF is hosted on that domain).",
    subNational: false,
  },
  TG: {
    countryCode: "TG",
    countryName: "Togo",
    authorityName: "CFE (Centre de Formalités des Entreprises)",
    url: "https://www.cfetogo.tg",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "cfetogo.tg is the CFE's own domain, confirmed directly via several official documents hosted on it.",
    subNational: false,
  },
  GN: {
    countryCode: "GN",
    countryName: "Guinea",
    authorityName: "APIP Guinée (Agence de Promotion des Investissements Privés)",
    url: "https://www.apip.gov.gn",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "Named as APIP's site by a Guinéenews report (Apr 2025, on its website relaunch) and independently by a 2019 investor guide. Not independently crawled — re-verify before relying on it for a launch.",
    subNational: false,
  },
  MA: {
    countryCode: "MA",
    countryName: "Morocco",
    authorityName: "OMPIC (Office Marocain de la Propriété Industrielle et Commerciale)",
    url: "https://www.ompic.ma",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "Named as the statutory commercial-registry authority's domain by an EU IP Helpdesk country fiche and independently by a third-party jurisdiction guide. Not independently crawled — re-verify before relying on it for a launch.",
    subNational: false,
  },
  TN: {
    countryCode: "TN",
    countryName: "Tunisia",
    authorityName: "RNE (Registre National des Entreprises)",
    url: "https://www.registre-entreprises.tn",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "registre-entreprises.tn confirmed as a live, indexed domain (ahrefs site profile) and named repeatedly by Tunisian press as the RNE's online portal.",
    subNational: false,
  },
  DZ: {
    countryCode: "DZ",
    countryName: "Algeria",
    authorityName: "CNRC (Centre National du Registre de Commerce)",
    url: "https://sidjilcom.cnrc.dz",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "sidjilcom.cnrc.dz named directly on the Ministry of Commerce's own CNRC page (commerce.gov.dz, confirmed directly).",
    subNational: false,
  },
  EG: {
    countryCode: "EG",
    countryName: "Egypt",
    authorityName: "GAFI (General Authority for Investment and Free Zones)",
    url: "https://www.gafi.gov.eg",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "gafi.gov.eg is GAFI's own domain, confirmed directly via multiple pages on it.",
    subNational: false,
  },
  ZA: {
    countryCode: "ZA",
    countryName: "South Africa",
    authorityName: "CIPC (Companies and Intellectual Property Commission) via BizPortal",
    url: "https://www.bizportal.gov.za",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "bizportal.gov.za is the CIPC-built government registration portal, confirmed directly, and linked from gov.za's own \"Register your company\" page.",
    subNational: false,
  },
  AO: {
    countryCode: "AO",
    countryName: "Angola",
    authorityName: "GUE (Guiché Único da Empresa)",
    url: "https://gue.gov.ao",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "Named as the GUE's current portal by a law-firm note on Angola's online commercial-registration rules and independently by a 2026 consumer guide. Not independently crawled — re-verify before relying on it for a launch.",
    subNational: false,
  },
  ZM: {
    countryCode: "ZM",
    countryName: "Zambia",
    authorityName: "PACRA (Patents and Companies Registration Agency)",
    url: "https://www.pacra.org.zm",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "pacra.org.zm is PACRA's own domain, confirmed directly, and matches the address WIPO's country profile lists for the agency.",
    subNational: false,
  },

  // ─── Not yet verified — do not add a URL here without a real, citable source. ───
  CM: {
    countryCode: "CM",
    countryName: "Cameroon",
    authorityName: "CFCE network (Centres de Formalités de Création d'Entreprises)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON,
    sourceNote: "The MyBusiness.cm platform (run with APME) is widely referenced by name, but no search result gave a confirmable live URL for it or for a CFCE/APME/MINPMEESA registration portal.",
    subNational: false,
  },
  CD: {
    countryCode: "CD",
    countryName: "Congo (DRC)",
    authorityName: "GUCE (Guichet Unique de Création d'Entreprise)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON,
    sourceNote: "GUCE's existence and a July 2026 website relaunch are reported, but no source gave its URL.",
    subNational: false,
  },
  MZ: {
    countryCode: "MZ",
    countryName: "Mozambique",
    authorityName: "BAU (Balcão de Atendimento Único)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON,
    sourceNote: "Only a single unconfirmed third-party guide names a domain (bau.gov.mz); no government or independent source confirmed it.",
    subNational: false,
  },
  ZW: {
    countryCode: "ZW",
    countryName: "Zimbabwe",
    authorityName: "Companies and Deeds Registry",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON,
    sourceNote: "No confirmed official portal found for the Companies Registry itself. (ZIMRA's zimra.co.zw is confirmed, but that is the tax authority, not the business-registration authority — not substituted here to avoid misleading the user.)",
    subNational: false,
  },
};

export function getGovernmentRegistrationLink(countryCode: string): GovernmentRegistrationLink | null {
  const cc = countryCode?.trim().toUpperCase();
  if (!cc) return null;
  return GOVERNMENT_REGISTRATION_LINKS[cc] ?? null;
}
