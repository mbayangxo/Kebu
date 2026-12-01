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
 *
 * Coverage: every code in lib/kebu-id/schemas.ts's AFRICAN_COUNTRY_CODES
 * (54 countries) has a row — verified where a real portal was confirmed,
 * honestly `verified: false` where it was not. A missing row would mean
 * `/register/[country]` or the GovernmentRegistrationCard silently fails
 * for a legitimate African country code, so every code must be present.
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
   * A short, honest description of the real registration process — only
   * populated when `verified` is true and the source material actually
   * described the process (not guessed). Shown on the `/register/[country]`
   * page. Left undefined (never fabricated) when not confirmed.
   */
  processSummary?: string;
  /**
   * Registration is nationally administered for this country (true for
   * every entry below). Kept as a field, not assumed, so a future
   * genuinely sub-national country (e.g. one where the authority differs
   * by city/region) can be added without reshaping the type.
   */
  subNational: false;
};

const VERIFIED_ON = "2026-11-29";
const VERIFIED_ON_2 = "2026-12-01";

export const GOVERNMENT_REGISTRATION_LINKS: Record<string, GovernmentRegistrationLink> = {
  SN: {
    countryCode: "SN",
    countryName: "Senegal",
    authorityName: "APIX (Agence de Promotion des Investissements et des Grands Travaux)",
    url: "https://www.investinsenegal.com",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "APIX's own contact listing on senegal.eregulations.org (the UN/World-Bank-affiliated official-procedures registry for Senegal) names investinsenegal.com as its site.",
    processSummary: "Senegal has a dedicated Kebu guide with real costs and offices for each legal structure — see the full step-by-step breakdown below rather than this summary.",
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
    processSummary: "Business names and companies are registered directly with the CAC, which runs its own online registration portal at cac.gov.ng.",
    subNational: false,
  },
  GH: {
    countryCode: "GH",
    countryName: "Ghana",
    authorityName: "Office of the Registrar of Companies (ORC)",
    url: "https://orc.gov.gh",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "orc.gov.gh is the ORC's own domain, confirmed directly, with multiple pages crawled on it (business-registration service page, forms, legislation).",
    processSummary: "Businesses and companies register directly with the Office of the Registrar of Companies at orc.gov.gh, which publishes its own forms and fee schedule.",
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
    processSummary: "Business and company registration runs online through BRS's eCitizen-linked portal at brsv2.ecitizen.go.ke.",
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
    processSummary: "BRELA runs an Online Registration System (ors.brela.go.tz) for business names and companies, reached from brela.go.tz or the National Business Portal.",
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
    processSummary: "Business names, companies and partnerships all register directly with URSB at ursb.go.ug.",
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
    processSummary: "Company registration runs entirely online through RDB's registration portal, reached from rdb.rw.",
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
    processSummary: "Commercial registration and business licensing are handled by MoTRI, which publishes the service directly on motri.gov.et.",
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
    processSummary: "CEPICI runs Côte d'Ivoire's one-stop shop for company creation, reached at cepici.gouv.ci.",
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
    processSummary: "API-Mali operates Mali's one-stop business-creation window; its own site is apimali.gov.ml.",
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
    processSummary: "MEBF runs the CEFORE one-stop shops where businesses register; its own site is me.bf.",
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
    processSummary: "Benin runs company registration through APIEx's monentreprise.bj platform.",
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
    processSummary: "Togo's CFE one-stop shop handles business creation; its own site is cfetogo.tg.",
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
    processSummary: "Companies and businesses register electronically with the RNE at registre-entreprises.tn.",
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
    processSummary: "CNRC runs Algeria's trade-register filings online at sidjilcom.cnrc.dz.",
    subNational: false,
  },
  EG: {
    countryCode: "EG",
    countryName: "Egypt",
    authorityName: "GAFI (General Authority for Investment and Free Zones)",
    url: "https://www.gafi.gov.eg",
    verified: true,
    verifiedOn: VERIFIED_ON,
    sourceNote: "gafi.gov.eg is GAFI's own domain, confirmed directly via multiple live pages (news items, e-portal announcement).",
    processSummary: "GAFI operates Egypt's one-stop company-incorporation window; its own e-portal is reached from gafi.gov.eg.",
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
    processSummary: "Company registration is free and fully online through BizPortal, the CIPC's own portal at bizportal.gov.za.",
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
    sourceNote: "pacra.org.zm is PACRA's own domain, confirmed directly via many live pages, and matches the address WIPO's country profile lists for the agency.",
    processSummary: "Business names and companies register directly with PACRA at pacra.org.zm.",
    subNational: false,
  },

  // ─── Verified 2026-12-01 (this expansion pass) ─────────────────────────
  BW: {
    countryCode: "BW",
    countryName: "Botswana",
    authorityName: "CIPA (Companies and Intellectual Property Authority)",
    url: "https://www.cipa.co.bw",
    verified: true,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "cipa.co.bw is named consistently across WIPO's country-profile contact page, ARIPO's member-state page and multiple independent third-party guides as CIPA's own domain. Not independently crawled in this pass — re-verify before relying on it for a launch.",
    processSummary: "CIPA runs company and business-name registration online through its Online Business Registration System (OBRS) at obrs.cipa.co.bw.",
    subNational: false,
  },
  NA: {
    countryCode: "NA",
    countryName: "Namibia",
    authorityName: "BIPA (Business and Intellectual Property Authority)",
    url: "https://www.bipa.na",
    verified: true,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "bipa.na is named as BIPA's contact domain by WIPO's own country-profile page and matches the authority named in the Business and Intellectual Property Authority Act 8 of 2016. Not independently crawled in this pass — re-verify before relying on it for a launch.",
    processSummary: "BIPA is Namibia's companies registrar; name reservation and incorporation are filed with BIPA before a separate NamRA tax registration.",
    subNational: false,
  },
  MW: {
    countryCode: "MW",
    countryName: "Malawi",
    authorityName: "Companies, Registrations and Intellectual Property Centre (CRIPC) — Malawi Business Registration System (MBRS)",
    url: "https://mbrs.gov.mw",
    verified: true,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "Both mbrs.gov.mw and registrargeneral.gov.mw were crawled directly. The Registrar General's own site states CRIPC assumed its business-registration and IP functions effective 1 April 2026, and routes online registration to mbrs.gov.mw.",
    processSummary: "Business registration runs online through the Malawi Business Registration System at mbrs.gov.mw, now operated under CRIPC (formerly the Registrar General's Department).",
    subNational: false,
  },
  LR: {
    countryCode: "LR",
    countryName: "Liberia",
    authorityName: "Liberia Business Registry (LBR)",
    url: "https://www.lbr.gov.lr",
    verified: true,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "www.lbr.gov.lr is named as the LBR's own address by a Liberia Revenue Authority page and independently by a corporate-law guide (Cliffe Dekker Hofmeyr). Not independently crawled in this pass — re-verify before relying on it for a launch.",
    processSummary: "Every business entity must register with the LBR before starting operations; the LBR coordinates name reservation, registration and a Taxpayer Identification Number with the Ministry of Finance.",
    subNational: false,
  },
  MG: {
    countryCode: "MG",
    countryName: "Madagascar",
    authorityName: "EDBM (Economic Development Board of Madagascar)",
    url: "https://www.edbm.mg",
    verified: true,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "edbm.mg is named consistently as EDBM's site by multiple independent directories (globalEDGE, DevelopmentAid). An older edbm.gov.mg address appears in one 2019-era source and may be outdated. Not independently crawled in this pass — re-verify before relying on it for a launch.",
    processSummary: "EDBM runs Madagascar's one-stop shop for company creation, established under Law n° 2007-036; registration can take as little as 48 hours in some offices.",
    subNational: false,
  },
  SS: {
    countryCode: "SS",
    countryName: "South Sudan",
    authorityName: "Ministry of Justice and Constitutional Affairs (MoJCA) — Directorate of Registration of Businesses",
    url: "https://brs.eservices.gov.ss",
    verified: true,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "Both mojca.gov.ss and brs.eservices.gov.ss were crawled directly; the ministry's own site names the Directorate of Registration of Businesses, Associations and NGOs and its electronic registration launch.",
    processSummary: "MoJCA's Directorate of Registration of Businesses runs electronic business registration at brs.eservices.gov.ss, replacing the earlier in-person-only process.",
    subNational: false,
  },
  SO: {
    countryCode: "SO",
    countryName: "Somalia",
    authorityName: "Federal Ministry of Commerce and Industry (MoCI)",
    url: "https://moci.gov.so",
    verified: true,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "moci.gov.so was crawled directly across multiple pages (mandate, licensing-and-business-registration). Its mandate page names the Somalia Business Registration and Licensing System (SBRLS) at ebusiness.gov.so as the online filing system.",
    processSummary: "MoCI operates the Somalia Business Registration and Licensing System online at ebusiness.gov.so; each Federal Member State also requires separate state-level registration, and Somaliland does not recognize the federal certificate.",
    subNational: false,
  },

  // ─── Not yet verified — do not add a URL here without a real, citable source. ───
  CM: {
    countryCode: "CM",
    countryName: "Cameroon",
    authorityName: "CFCE network (Centres de Formalités de Création d'Entreprises), run by APME / Ministry of SMEs",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "Re-checked 2026-12-01: the original MyBusiness.cm platform (built on UNCTAD eRegistrations) was reportedly succeeded by an upgraded system named EasyBusiness.cm, per a single UNCTAD/EU-linked project page (businessfacilitation.org, timeline Sept 2020 - June 2024) that gives https://easybusiness.cm as its address. That is only one source for the domain — short of this file's two-independent-source bar — and the project page's own timeline suggests it may already be out of date. Not promoted to verified; re-check easybusiness.cm directly (and whether mybusiness.cm still resolves) before trusting it.",
    subNational: false,
  },
  CD: {
    countryCode: "CD",
    countryName: "Congo (DRC)",
    authorityName: "GUCE (Guichet Unique de Création d'Entreprise), under the Ministry of Justice",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "Re-checked 2026-12-01: GUCE's legal basis (Décret n° 14/014 du 08 mai 2014, succeeding a 2012 decree) and its placement under the Minister of Justice are confirmed by multiple secondary legal sources, and Congolese press (Mediacongo, ACP.cd) reports ongoing GUCE activity through mid-2026. None of these sources gave a confirmable GUCE website address (neither \"guce.cd\" nor \"guichetunique.cd\" could be confirmed) — still not verified.",
    subNational: false,
  },
  MZ: {
    countryCode: "MZ",
    countryName: "Mozambique",
    authorityName: "BAU (Balcão de Atendimento Único), Ministry of Economy — legal entity register kept separately by SRN (Ministry of Justice)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "Re-checked 2026-12-01: independent reporting (Club of Mozambique, AIM News) confirms the BAU was converted into a public institute under the Ministry of Economy and still coordinates company-creation steps, but the actual legal-entity register (Registo de Entidades Legais) is kept by the Serviço de Registos e Notariado (SRN) under the Ministry of Justice, not the BAU. No source gave a confirmable website for either body — the earlier unconfirmed bau.gov.mz guess is still not promoted to verified.",
    subNational: false,
  },
  ZW: {
    countryCode: "ZW",
    countryName: "Zimbabwe",
    authorityName: "Companies and Deeds Registry (now the Department of Deeds, Companies and Intellectual Property)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "Re-checked 2026-12-01: still no confirmed official portal for the registry itself (now styled the Department of Deeds, Companies and Intellectual Property, Century House East, Harare, per a corporate-law guide). ZIMRA's zimra.co.zw remains confirmed live and is where tax/Business-Partner registration happens, but ZIMRA is the tax authority, not the companies registry — still deliberately not substituted here, to avoid misleading the user.",
    subNational: false,
  },

  // ─── Not yet verified — researched 2026-12-01, no confirmed portal found. ───
  MU: {
    countryCode: "MU",
    countryName: "Mauritius",
    authorityName: "CBRD (Corporate and Business Registration Department)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "The CBRD and its CBRIS online filing system are named repeatedly (EDB Mauritius, Mauritius IFC, chamber of commerce pages), but no search result gave a confirmable official CBRD/CBRIS domain. A chamber page lists a 1995-dated contact, too old to trust for a current URL.",
    subNational: false,
  },
  GM: {
    countryCode: "GM",
    countryName: "Gambia",
    authorityName: "Companies Registry (Ministry of Justice)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "Ministry of Justice pages describe the Registrar of Companies and the Single Window Business Registry, but results gave inconsistent domains (moj.gov.gm vs moj.gm) and no single confirmable registry URL. An OCCRP investigation also found an unsanctioned registry impersonating the real one — a reason not to guess a URL here.",
    subNational: false,
  },
  SL: {
    countryCode: "SL",
    countryName: "Sierra Leone",
    authorityName: "Office of the Administrator and Registrar General (OARG) / National Investment Board (NIB)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "Sources disagree on which body currently registers companies: older material names the Corporate Affairs Commission (CAC), while a US Embassy guide says NIB now registers companies and OARG registers sole proprietorships/partnerships. No confirmed URL for any of the three.",
    subNational: false,
  },
  MR: {
    countryCode: "MR",
    countryName: "Mauritania",
    authorityName: "Guichet Unique (Ministère des Finances)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "The one-stop shop is attached to the Ministry of Economy and Finances and is described in several secondary guides, but no source gave a confirmable official website.",
    subNational: false,
  },
  NE: {
    countryCode: "NE",
    countryName: "Niger",
    authorityName: "Maison de l'Entreprise (Guichet Unique, Niamey)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "Sources disagree on the exact body name (Maison de l'Entreprise under the CCIN, a CFE, or CNIP) and no source gave a confirmable official website for any of them.",
    subNational: false,
  },
  GA: {
    countryCode: "GA",
    countryName: "Gabon",
    authorityName: "ANPI-Gabon (Agence Nationale de Promotion des Investissements)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "ANPI-Gabon's one-stop desk (guichet unique) for company creation is well documented in Gabonese press, but no search result gave a confirmable official ANPI-Gabon website.",
    subNational: false,
  },
  BI: {
    countryCode: "BI",
    countryName: "Burundi",
    authorityName: "Agence de Développement du Burundi (ADB, replacing the former Agence de Promotion des Investissements)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "Sources describe a legal reform replacing the former investment-promotion agency (API) with the ADB, but the reform's exact date and the agency's current website are unconfirmed.",
    subNational: false,
  },
  CG: {
    countryCode: "CG",
    countryName: "Congo-Brazzaville",
    authorityName: "ACPCE (Agence Congolaise pour la Création des Entreprises)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "Multiple independent news sources (AllAfrica, CIO Mag) confirm ACPCE launched an online company-creation platform around December 2025, but none gave its URL.",
    subNational: false,
  },
  TD: {
    countryCode: "TD",
    countryName: "Chad",
    authorityName: "ANIE (Agence Nationale des Investissements et des Exportations)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "ANIE runs Chad's one-stop shop and a digital formalization platform per Chadian press (tchadinfos.com), but no source gave a confirmable official website.",
    subNational: false,
  },
  CV: {
    countryCode: "CV",
    countryName: "Cabo Verde",
    authorityName: "Casa do Cidadão — Empresa no Dia",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "The \"Empresa no Dia\" one-hour, in-person company-creation service at Casa do Cidadão counters is well documented, and a 2026 ministerial order references a Plataforma Empresa Online (PEO), but no source confirmed the PEO is live or gave its URL. The official gazette domain (boe.incv.cv) is not a registration portal.",
    subNational: false,
  },
  DJ: {
    countryCode: "DJ",
    countryName: "Djibouti",
    authorityName: "ANPI (Agence Nationale de Promotion des Investissements)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "ANPI runs Djibouti's guichet unique for company formation under Decree n° 146/2018/PR/MAPCl, but one directory source reported the agency's domain as unreachable, and no current URL could be confirmed.",
    subNational: false,
  },
  SD: {
    countryCode: "SD",
    countryName: "Sudan",
    authorityName: "Commercial Registrar (Ministry of Justice)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "A US Commercial Service guide says there is no online business-registration process in Sudan; registration runs through the Commercial Registrar in person, and sudaninvest.org (the investment authority, not the registrar) is the closest official-looking site found.",
    subNational: false,
  },
  GQ: {
    countryCode: "GQ",
    countryName: "Equatorial Guinea",
    authorityName: "Registro Mercantil / Ventanilla Única Empresarial",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "A one-stop shop (Ventanilla Única Empresarial) was established by Decree No. 67/2017, but one guide states there is no public online business registry for Equatorial Guinea, and no official URL could be confirmed.",
    subNational: false,
  },
  GW: {
    countryCode: "GW",
    countryName: "Guinea-Bissau",
    authorityName: "CFE (Centro de Formalização de Empresas)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "The CFE one-stop shop for company formalization is described in multiple guides, but no source gave a confirmable official website.",
    subNational: false,
  },
  CF: {
    countryCode: "CF",
    countryName: "Central African Republic",
    authorityName: "ANDE / Guichet Unique (Ministère du Commerce et de l'Industrie)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "A 2025 government report describes a guichet unique reform that cut registration time to five days, filed at the Ministry of Commerce and Industry or the Commercial Court, but no source gave a confirmable ANDE or guichet unique website.",
    subNational: false,
  },
  KM: {
    countryCode: "KM",
    countryName: "Comoros",
    authorityName: "ANPI (disputed — some sources name ANAC or the Ministry of Finance instead)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "Sources disagree on the exact agency (ANPI, ANAC, or the Ministry of Finance) and none gave a confirmable official registration website; filing ultimately goes through the Commercial Court (RCCM).",
    subNational: false,
  },
  LY: {
    countryCode: "LY",
    countryName: "Libya",
    authorityName: "Commercial Registry Authority (Ministry of Economy and Trade)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "The Commercial Registry Authority is named in a digitalization-project partner list and Libya Herald reporting, but no confirmable official website was found, and the registry is reported to be fragmented between Libya's two rival administrations.",
    subNational: false,
  },
  ER: {
    countryCode: "ER",
    countryName: "Eritrea",
    authorityName: "Ministry of Trade and Industry (MOTI)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "Multiple third-party guides state Eritrea has no public business registry accessible online; registration runs in person through MOTI's License Department.",
    subNational: false,
  },
  LS: {
    countryCode: "LS",
    countryName: "Lesotho",
    authorityName: "One-Stop Business Facilitation Centre (OBFC)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "The OBFC (under the Ministry of Trade, Industry, Business Development and Tourism) is named on Lesotho's own gov.ls services list, but no confirmable OBFC-specific website was found in this search.",
    subNational: false,
  },
  SZ: {
    countryCode: "SZ",
    countryName: "Eswatini",
    authorityName: "Registrar of Companies (reform underway toward ECIPA)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "A gov.sz page describes the Registrar of Companies' mission under the Companies Act No. 8 of 2009, and a government reform program (business.gov.sz) is building a new online registry that may not yet be live. A third-party guide's cipa.org.sz address could not be independently confirmed.",
    subNational: false,
  },
  SC: {
    countryCode: "SC",
    countryName: "Seychelles",
    authorityName: "Registrar of Companies (Registrar General's Office)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "Domestic companies register with the Registrar General's Office under the Companies Act 1972; offshore IBCs go through the Financial Services Authority instead. No confirmed URL for the Registrar General's Office itself — the Seychelles Revenue Commission's src.gov.sc is a tax-authority domain, not the companies registry, and is deliberately not substituted here.",
    subNational: false,
  },
  ST: {
    countryCode: "ST",
    countryName: "São Tomé and Príncipe",
    authorityName: "Guiché Único para Criação de Empresas (GUE)",
    url: null,
    verified: false,
    verifiedOn: VERIFIED_ON_2,
    sourceNote: "The one-stop company-creation counter (Guiché Único) is described in an official investment guide (via FAOLEX) and a PLMJ legal newsletter, but no source gave a confirmable official website.",
    subNational: false,
  },
};

export function getGovernmentRegistrationLink(countryCode: string): GovernmentRegistrationLink | null {
  const cc = countryCode?.trim().toUpperCase();
  if (!cc) return null;
  return GOVERNMENT_REGISTRATION_LINKS[cc] ?? null;
}
