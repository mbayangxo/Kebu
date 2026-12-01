# Government business-registration links — verification log

Backs `lib/kebu-id/government-registration-links.ts`. Kebu does not file legal
business registration with any government — tax ID, trade register, articles
of incorporation, etc. are a real government function. This feature only
points a founder to the correct **official** portal for the country (and,
where their legal-structure module exists, region) they already entered in
Kebu's own registration flow (`/business/register`, and the "Operations" tab
of a business's Kebu profile).

**Hard rule:** every `url` in that file was checked against a named, citable
source on the date below. A country with no confirmed official portal is
`verified: false` with `url: null` — never a guessed or "plausible-looking"
link. Re-verify periodically; government portals move.

Scope: as of 2026-12-01, **all 54 countries** in `lib/kebu-id/schemas.ts`'s
`AFRICAN_COUNTRY_CODES` — every country code a business record can actually
carry. The first 25 rows (through Zambia/Zimbabwe) were researched on
2026-11-29, scoped at the time to `lib/locale.ts`'s `COUNTRY_LOCALE` entries;
the remaining 29 were researched on 2026-12-01 to close the gap so
`/register/[country]` (and the `GovernmentRegistrationCard`) never silently
fails for a legitimate African country code. Senegal (`SN`) is the only
country with a live Kebu ID legal-structure module
(`lib/kebu-id/countries/sn.ts`) as of this writing — see
`docs/COUNTRY_EXPANSION.md` — but this link card and the `/register/[country]`
page work for any country code already stored on a business record, so they
need no further work as more country modules ship.

All checks below were run via live web search on **2026-11-29** (first 25
rows) or **2026-12-01** (remaining 29 rows, marked below).

| Country | Code | Authority | URL | Status | Source / how it was confirmed |
|---|---|---|---|---|---|
| Senegal | SN | APIX (Agence de Promotion des Investissements et des Grands Travaux) | https://www.investinsenegal.com | Verified | APIX's own contact listing on senegal.eregulations.org (UN/World Bank-affiliated official-procedures registry) names investinsenegal.com as its site. |
| Nigeria | NG | Corporate Affairs Commission (CAC) | https://www.cac.gov.ng | Verified | cac.gov.ng is CAC's own domain; appeared directly as the top live result. |
| Ghana | GH | Office of the Registrar of Companies (ORC) | https://orc.gov.gh | Verified | orc.gov.gh is ORC's own domain; appeared directly, with multiple pages crawled on it (business-registration service page, forms, legislation). |
| Kenya | KE | Business Registration Service (BRS) / eCitizen | https://brs.go.ke | Verified | brs.go.ke is BRS's own domain, confirmed directly. Online filing runs through brsv2.ecitizen.go.ke per BRS's own FAQ PDF. |
| Tanzania | TZ | Business Registrations and Licensing Agency (BRELA) | https://www.brela.go.tz | Verified | Tanzania's National Business Portal (business.go.tz, crawled directly) routes registration to BRELA; online filings run through ors.brela.go.tz (named by a BRELA knowledge-base article). |
| Uganda | UG | Uganda Registration Services Bureau (URSB) | https://ursb.go.ug | Verified | ursb.go.ug is URSB's own domain, confirmed directly with many live subpages. |
| Rwanda | RW | Rwanda Development Board (RDB) | https://rdb.rw | Verified | rdb.rw is RDB's own domain, confirmed directly. Online registration runs through org.rdb.rw per RDB's own investment-promotion page. |
| Ethiopia | ET | Ministry of Trade and Regional Integration (MoTRI) | https://motri.gov.et | Verified | motri.gov.et is MoTRI's own domain, confirmed directly, with a live commercial-registration service-category page. |
| Côte d'Ivoire | CI | CEPICI (Centre de Promotion des Investissements en Côte d'Ivoire) | https://www.cepici.gouv.ci | Verified | cepici.gouv.ci is CEPICI's own domain, confirmed directly via several hosted documents, and corroborated by the government's servicepublic.gouv.ci portal (also crawled directly). |
| Mali | ML | API-Mali (Agence pour la Promotion des Investissements au Mali) | https://apimali.gov.ml | Verified | apimali.gov.ml is API-Mali's own domain; its 2025 agency presentation PDF is hosted there, confirmed directly. |
| Burkina Faso | BF | Maison de l'Entreprise du Burkina Faso (MEBF) / CEFORE | https://www.me.bf | Verified | me.bf is MEBF's own domain, confirmed directly via several official documents hosted on it (decree, training catalogue, newsletters). MEBF runs the CEFORE one-stop shops. |
| Benin | BJ | APIEx (Agence de Promotion des Investissements et des Exportations) | https://monentreprise.bj | Verified | monentreprise.bj is APIEx's registration platform; its practical guide PDF is hosted on that domain, confirmed directly. Corroborated by gouv.bj news coverage of the Feb 2020 launch. |
| Togo | TG | CFE (Centre de Formalités des Entreprises) | https://www.cfetogo.tg | Verified | cfetogo.tg is the CFE's own domain, confirmed directly via several official documents hosted on it (its own report, bulletins). |
| Guinea | GN | APIP Guinée (Agence de Promotion des Investissements Privés) | https://www.apip.gov.gn | Verified (moderate confidence — re-check before relying on it) | Named as APIP's site by a Guinéenews report (April 2025, on its website relaunch) and independently by a 2019 investor guide. Not independently crawled in this pass. |
| Cameroon | CM | CFCE network (Centres de Formalités de Création d'Entreprises), run by APME / Ministry of SMEs | — | **Not verified (re-checked 2026-12-01)** | The MyBusiness.cm platform (run with APME) is referenced by name across EU/UNCTAD sources. Re-checked 2026-12-01: a single UNCTAD/EU-linked project page (businessfacilitation.org) names a reported successor, EasyBusiness.cm (easybusiness.cm) — only one source for that domain, short of this file's two-source bar, and the project's own timeline (Sept 2020 - June 2024) suggests it may be stale. Do not add a URL without independently confirming it. |
| Congo (DRC) | CD | GUCE (Guichet Unique de Création d'Entreprise), under the Ministry of Justice | — | **Not verified (re-checked 2026-12-01)** | GUCE's existence and a July 2026 website relaunch are reported (mediacongo.net). Re-checked 2026-12-01: its legal basis (Décret n° 14/014 du 08 mai 2014) and Ministry of Justice oversight are confirmed by secondary legal sources, but no source — in either pass — gave a confirmable GUCE URL. |
| Morocco | MA | OMPIC (Office Marocain de la Propriété Industrielle et Commerciale) | https://www.ompic.ma | Verified (moderate confidence — re-check before relying on it) | Named as the statutory commercial-registry authority's domain by an EU IP Helpdesk country fiche and independently by a third-party jurisdiction guide (businessdataguide.com). Not independently crawled in this pass. |
| Tunisia | TN | RNE (Registre National des Entreprises) / CNRE | https://www.registre-entreprises.tn | Verified | registre-entreprises.tn confirmed as a live, indexed domain (ahrefs site-profile page, crawled directly) and named repeatedly by Tunisian press (Tuniscope, AllAfrica) as the RNE's online portal. |
| Algeria | DZ | CNRC (Centre National du Registre de Commerce) | https://sidjilcom.cnrc.dz | Verified | sidjilcom.cnrc.dz named directly on the Ministry of Commerce's own CNRC page (commerce.gov.dz, crawled directly), and independently by a third-party guide. |
| Egypt | EG | GAFI (General Authority for Investment and Free Zones) | https://www.gafi.gov.eg | Verified | gafi.gov.eg is GAFI's own domain, confirmed directly via multiple live pages (news items, e-portal announcement). |
| South Africa | ZA | CIPC (Companies and Intellectual Property Commission) via BizPortal | https://www.bizportal.gov.za | Verified | bizportal.gov.za is the CIPC-built government registration portal, confirmed directly, and linked from gov.za's own "Register your company" page (also crawled directly). |
| Mozambique | MZ | BAU (Balcão de Atendimento Único), Ministry of Economy — legal entity register kept separately by SRN (Ministry of Justice) | — | **Not verified (re-checked 2026-12-01)** | Only a single unconfirmed third-party guide names a domain (bau.gov.mz); no government or independent source in the original search confirmed it. Re-checked 2026-12-01: independent reporting (Club of Mozambique, AIM News) confirms the BAU became a public institute, but the real legal-entity register is kept by SRN under the Ministry of Justice, not the BAU — no confirmable URL for either body. |
| Angola | AO | GUE (Guiché Único da Empresa) | https://gue.gov.ao | Verified (moderate confidence — re-check before relying on it) | Named as the GUE's current portal by a law-firm note (VdA Legal Partners) on Angola's online commercial-registration rules, and independently by a 2026 consumer guide (Reclame AQUI). Not independently crawled in this pass. |
| Zambia | ZM | PACRA (Patents and Companies Registration Agency) | https://www.pacra.org.zm | Verified | pacra.org.zm is PACRA's own domain, confirmed directly via many live pages, and matches the address WIPO's country profile lists for the agency. |
| Zimbabwe | ZW | Companies and Deeds Registry (now the Department of Deeds, Companies and Intellectual Property) | — | **Not verified (re-checked 2026-12-01)** | No confirmed official portal found for the Companies Registry itself, in either pass. ZIMRA's own site (zimra.co.zw) is confirmed live, but ZIMRA is the *tax* authority, not the business-registration authority — deliberately not substituted here, to avoid pointing a founder to the wrong agency. |
| Botswana | BW | CIPA (Companies and Intellectual Property Authority) | https://www.cipa.co.bw | Verified (2026-12-01, moderate confidence — not independently crawled) | cipa.co.bw named consistently by WIPO's country-profile contact page, ARIPO's member-state page, and multiple independent third-party guides. |
| Namibia | NA | BIPA (Business and Intellectual Property Authority) | https://www.bipa.na | Verified (2026-12-01, moderate confidence — not independently crawled) | bipa.na named as BIPA's contact domain by WIPO's own country-profile page; matches the authority named in the BIPA Act 8 of 2016. |
| Malawi | MW | CRIPC (Companies, Registrations and Intellectual Property Centre) / MBRS | https://mbrs.gov.mw | Verified (2026-12-01) | Both mbrs.gov.mw and registrargeneral.gov.mw crawled directly; the Registrar General's own site states CRIPC assumed its functions effective 1 April 2026 and routes online registration to mbrs.gov.mw. |
| Liberia | LR | Liberia Business Registry (LBR) | https://www.lbr.gov.lr | Verified (2026-12-01, moderate confidence — not independently crawled) | www.lbr.gov.lr named as LBR's own address by a Liberia Revenue Authority page and independently by a Cliffe Dekker Hofmeyr corporate-law guide. |
| Madagascar | MG | EDBM (Economic Development Board of Madagascar) | https://www.edbm.mg | Verified (2026-12-01, moderate confidence — not independently crawled) | edbm.mg named consistently by globalEDGE and DevelopmentAid directory entries; an older edbm.gov.mg address appears in one 2019-era source and may be outdated. |
| South Sudan | SS | Ministry of Justice and Constitutional Affairs (MoJCA) — Directorate of Registration of Businesses | https://brs.eservices.gov.ss | Verified (2026-12-01) | Both mojca.gov.ss and brs.eservices.gov.ss crawled directly; the ministry's own site names its electronic business-registration launch. |
| Somalia | SO | Federal Ministry of Commerce and Industry (MoCI) | https://moci.gov.so | Verified (2026-12-01) | moci.gov.so crawled directly across multiple pages; its mandate page names the online Somalia Business Registration and Licensing System (SBRLS) at ebusiness.gov.so. |
| Mauritius | MU | CBRD (Corporate and Business Registration Department) | — | **Not verified (2026-12-01)** | CBRD and its CBRIS filing system are named repeatedly by EDB Mauritius and chamber-of-commerce pages, but no confirmable official domain was found; one chamber contact page is dated 1995. |
| Gambia | GM | Companies Registry (Ministry of Justice) | — | **Not verified (2026-12-01)** | Ministry of Justice pages describe the Registrar of Companies, but results gave inconsistent domains (moj.gov.gm vs moj.gm); an OCCRP investigation also found an unsanctioned registry impersonating the real one. |
| Sierra Leone | SL | OARG / National Investment Board (NIB) | — | **Not verified (2026-12-01)** | Sources disagree whether CAC, NIB, or OARG currently registers companies; no confirmed URL for any of the three. |
| Mauritania | MR | Guichet Unique (Ministère des Finances) | — | **Not verified (2026-12-01)** | The one-stop shop is described in secondary guides only; no confirmable official website found. |
| Niger | NE | Maison de l'Entreprise (Guichet Unique, Niamey) | — | **Not verified (2026-12-01)** | Sources disagree on the exact body name (Maison de l'Entreprise, a CFE, or CNIP); no confirmable official website for any. |
| Gabon | GA | ANPI-Gabon | — | **Not verified (2026-12-01)** | ANPI-Gabon's one-stop desk is well documented in Gabonese press, but no confirmable official website was found. |
| Burundi | BI | Agence de Développement du Burundi (ADB, replacing the former API) | — | **Not verified (2026-12-01)** | A legal reform replacing API with ADB is reported, but the reform's date and the agency's current website are unconfirmed. |
| Congo-Brazzaville | CG | ACPCE (Agence Congolaise pour la Création des Entreprises) | — | **Not verified (2026-12-01)** | Independent news sources confirm ACPCE launched an online platform around December 2025, but none gave its URL. |
| Chad | TD | ANIE (Agence Nationale des Investissements et des Exportations) | — | **Not verified (2026-12-01)** | ANIE's one-stop shop and digital platform are reported by Chadian press, but no confirmable official website found. |
| Cabo Verde | CV | Casa do Cidadão — Empresa no Dia | — | **Not verified (2026-12-01)** | The in-person "Empresa no Dia" service is well documented; a referenced online platform (PEO) could not be confirmed live, and the gazette domain boe.incv.cv is not a registration portal. |
| Djibouti | DJ | ANPI | — | **Not verified (2026-12-01)** | ANPI's guichet unique is documented under Decree n° 146/2018/PR/MAPCl, but one source reported its domain unreachable and no current URL was confirmed. |
| Sudan | SD | Commercial Registrar (Ministry of Justice) | — | **Not verified (2026-12-01)** | A US Commercial Service guide states there is no online registration process; sudaninvest.org is the investment authority, not the registrar. |
| Equatorial Guinea | GQ | Registro Mercantil / Ventanilla Única Empresarial | — | **Not verified (2026-12-01)** | A one-stop shop was established by Decree No. 67/2017, but one guide states there is no public online registry; no official URL confirmed. |
| Guinea-Bissau | GW | CFE (Centro de Formalização de Empresas) | — | **Not verified (2026-12-01)** | The CFE one-stop shop is described in multiple guides; no confirmable official website found. |
| Central African Republic | CF | ANDE / Guichet Unique (Ministère du Commerce) | — | **Not verified (2026-12-01)** | A 2025 government report describes a 5-day guichet unique reform; no confirmable ANDE or guichet unique website found. |
| Comoros | KM | ANPI (disputed — ANAC or Ministry of Finance also named) | — | **Not verified (2026-12-01)** | Sources disagree on the exact agency; no confirmable official registration website found. |
| Libya | LY | Commercial Registry Authority (Ministry of Economy and Trade) | — | **Not verified (2026-12-01)** | Named in a digitalization-project partner list and Libya Herald reporting; no confirmable website, and the registry is reported fragmented between Libya's two rival administrations. |
| Eritrea | ER | Ministry of Trade and Industry (MOTI) | — | **Not verified (2026-12-01)** | Multiple guides state Eritrea has no public business registry accessible online. |
| Lesotho | LS | One-Stop Business Facilitation Centre (OBFC) | — | **Not verified (2026-12-01)** | OBFC is named on Lesotho's own gov.ls services list, but no OBFC-specific website was confirmed. |
| Eswatini | SZ | Registrar of Companies (reform underway toward ECIPA) | — | **Not verified (2026-12-01)** | gov.sz describes the Registrar of Companies' mission; a reform program (business.gov.sz) is building a new registry that may not yet be live; a third-party cipa.org.sz address was not independently confirmed. |
| Seychelles | SC | Registrar of Companies (Registrar General's Office) | — | **Not verified (2026-12-01)** | Domestic companies register under the Companies Act 1972; no confirmed registrar URL. The tax authority's src.gov.sc is deliberately not substituted, matching the Zimbabwe/ZIMRA precedent above. |
| São Tomé and Príncipe | ST | Guiché Único para Criação de Empresas (GUE) | — | **Not verified (2026-12-01)** | The one-stop counter is described in an official investment guide (via FAOLEX) and a PLMJ legal newsletter; no confirmable official website found. |

**28 verified, 26 not verified, out of all 54 African countries.**

## Updating this file

1. Re-run the verification searches (or open the cited pages directly) before
   changing a `verified: false` row to `true`, or before changing any URL.
2. Update both this table and the matching entry in
   `lib/kebu-id/government-registration-links.ts` together — they must agree.
3. Never copy a URL from a repository, web page, or AI output that merely
   *looks* official. A guessed `.gov` domain is still a guess.
4. The regression test in `tests/kebu-id/government-registration-links.test.ts`
   enforces the structural rule (verified ⇒ real https URL; not verified ⇒
   `url: null`) but cannot check that a URL is *actually* the right one —
   that check is manual, and this log is the record of having done it.
