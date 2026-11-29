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

Scope: the 25 real countries in `lib/locale.ts`'s `COUNTRY_LOCALE` (the
platform's explicit, coded country targeting), minus the 4 pseudo "diaspora"
entries, which are not registration jurisdictions. Senegal (`SN`) is the only
country with a live Kebu ID legal-structure module
(`lib/kebu-id/countries/sn.ts`) as of this writing — see
`docs/COUNTRY_EXPANSION.md` — but this link card works for any country code
already stored on a business record, so it needs no further work as more
country modules ship.

All checks below were run via live web search on **2026-11-29**.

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
| Cameroon | CM | CFCE network (Centres de Formalités de Création d'Entreprises) | — | **Not verified** | The MyBusiness.cm platform (run with APME) is referenced by name across EU/UNCTAD sources, but no search result gave a confirmable live URL for it or for a CFCE/APME/MINPMEESA portal. Do not add a URL without re-confirming. |
| Congo (DRC) | CD | GUCE (Guichet Unique de Création d'Entreprise) | — | **Not verified** | GUCE's existence and a July 2026 website relaunch are reported (mediacongo.net), but no source in this search gave its URL. |
| Morocco | MA | OMPIC (Office Marocain de la Propriété Industrielle et Commerciale) | https://www.ompic.ma | Verified (moderate confidence — re-check before relying on it) | Named as the statutory commercial-registry authority's domain by an EU IP Helpdesk country fiche and independently by a third-party jurisdiction guide (businessdataguide.com). Not independently crawled in this pass. |
| Tunisia | TN | RNE (Registre National des Entreprises) / CNRE | https://www.registre-entreprises.tn | Verified | registre-entreprises.tn confirmed as a live, indexed domain (ahrefs site-profile page, crawled directly) and named repeatedly by Tunisian press (Tuniscope, AllAfrica) as the RNE's online portal. |
| Algeria | DZ | CNRC (Centre National du Registre de Commerce) | https://sidjilcom.cnrc.dz | Verified | sidjilcom.cnrc.dz named directly on the Ministry of Commerce's own CNRC page (commerce.gov.dz, crawled directly), and independently by a third-party guide. |
| Egypt | EG | GAFI (General Authority for Investment and Free Zones) | https://www.gafi.gov.eg | Verified | gafi.gov.eg is GAFI's own domain, confirmed directly via multiple live pages (news items, e-portal announcement). |
| South Africa | ZA | CIPC (Companies and Intellectual Property Commission) via BizPortal | https://www.bizportal.gov.za | Verified | bizportal.gov.za is the CIPC-built government registration portal, confirmed directly, and linked from gov.za's own "Register your company" page (also crawled directly). |
| Mozambique | MZ | BAU (Balcão de Atendimento Único) | — | **Not verified** | Only a single unconfirmed third-party guide names a domain (bau.gov.mz); no government or independent source in this search confirmed it. |
| Angola | AO | GUE (Guiché Único da Empresa) | https://gue.gov.ao | Verified (moderate confidence — re-check before relying on it) | Named as the GUE's current portal by a law-firm note (VdA Legal Partners) on Angola's online commercial-registration rules, and independently by a 2026 consumer guide (Reclame AQUI). Not independently crawled in this pass. |
| Zambia | ZM | PACRA (Patents and Companies Registration Agency) | https://www.pacra.org.zm | Verified | pacra.org.zm is PACRA's own domain, confirmed directly via many live pages, and matches the address WIPO's country profile lists for the agency. |
| Zimbabwe | ZW | Companies and Deeds Registry | — | **Not verified** | No confirmed official portal found for the Companies Registry itself. ZIMRA's own site (zimra.co.zw) is confirmed live, but ZIMRA is the *tax* authority, not the business-registration authority — deliberately not substituted here, to avoid pointing a founder to the wrong agency. |

**21 verified, 4 not verified, out of 25 countries checked.**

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
