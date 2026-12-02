import { describe, expect, it } from "vitest";
import { AFRICAN_COUNTRY_CODES } from "@/lib/kebu-id/schemas";
import {
  getRegistrationRouteForCountryCode,
  listCountryRegistrations,
  resolveCountryRegistration,
  slugifyCountryName,
} from "@/lib/register/country-registration-data";

describe("country-registration-data — resolution for /register/[country]", () => {
  it("covers every African country code lib/kebu-id/schemas.ts knows about — none silently missing", () => {
    const all = listCountryRegistrations();
    expect(all.length).toBe(AFRICAN_COUNTRY_CODES.length);
    const codes = new Set(all.map((e) => e.countryCode));
    for (const code of AFRICAN_COUNTRY_CODES) {
      expect(codes.has(code)).toBe(true);
    }
  });

  it("gives every country a unique, non-empty slug — no two countries collide on one route", () => {
    const all = listCountryRegistrations();
    const slugs = all.map((e) => e.slug);
    for (const slug of slugs) {
      expect(slug.length).toBeGreaterThan(0);
    }
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it("resolves Senegal by code and by the exact slug the static page already uses", () => {
    expect(resolveCountryRegistration("SN")?.slug).toBe("senegal");
    expect(resolveCountryRegistration("sn")?.slug).toBe("senegal");
    expect(resolveCountryRegistration("senegal")?.countryCode).toBe("SN");
    expect(resolveCountryRegistration("Senegal")?.countryCode).toBe("SN");
  });

  it("resolves by ISO alpha-2 code for several real countries, case-insensitively", () => {
    expect(resolveCountryRegistration("NG")?.slug).toBe("nigeria");
    expect(resolveCountryRegistration("ng")?.slug).toBe("nigeria");
    expect(resolveCountryRegistration("GH")?.slug).toBe("ghana");
    expect(resolveCountryRegistration("KE")?.slug).toBe("kenya");
    expect(resolveCountryRegistration("ZA")?.slug).toBe("south-africa");
    expect(resolveCountryRegistration("BW")?.slug).toBe("botswana");
    expect(resolveCountryRegistration("SO")?.slug).toBe("somalia");
    expect(resolveCountryRegistration("SS")?.slug).toBe("south-sudan");
  });

  it("resolves by country-name slug for countries with punctuation/diacritics in their names", () => {
    expect(resolveCountryRegistration("cote-d-ivoire")?.countryCode).toBe("CI");
    expect(resolveCountryRegistration("congo-drc")?.countryCode).toBe("CD");
    expect(resolveCountryRegistration("sao-tome-and-principe")?.countryCode).toBe("ST");
    expect(resolveCountryRegistration("congo-brazzaville")?.countryCode).toBe("CG");
  });

  it("slugifies country names the way the resolver expects (diacritics stripped, punctuation hyphenated)", () => {
    expect(slugifyCountryName("Côte d'Ivoire")).toBe("cote-d-ivoire");
    expect(slugifyCountryName("Congo (DRC)")).toBe("congo-drc");
    expect(slugifyCountryName("São Tomé and Príncipe")).toBe("sao-tome-and-principe");
  });

  it("returns null for an unknown country, rather than guessing one", () => {
    expect(resolveCountryRegistration("ZZ")).toBeNull();
    expect(resolveCountryRegistration("narnia")).toBeNull();
    expect(resolveCountryRegistration("")).toBeNull();
    expect(resolveCountryRegistration(null)).toBeNull();
    expect(resolveCountryRegistration(undefined)).toBeNull();
  });

  it("carries verified=true entries through with a real https URL, and verified=false ones with url:null", () => {
    for (const entry of listCountryRegistrations()) {
      if (entry.verified) {
        expect(entry.url).toBeTruthy();
        expect(new URL(entry.url as string).protocol).toBe("https:");
      } else {
        expect(entry.url).toBeNull();
      }
    }
  });

  describe("getRegistrationRouteForCountryCode — the link-building helper the onboarding flow uses", () => {
    it("builds the correct /register/<slug> route for a resolvable country code", () => {
      expect(getRegistrationRouteForCountryCode("SN")).toBe("/register/senegal");
      expect(getRegistrationRouteForCountryCode("NG")).toBe("/register/nigeria");
      expect(getRegistrationRouteForCountryCode("ng")).toBe("/register/nigeria");
      expect(getRegistrationRouteForCountryCode("KE")).toBe("/register/kenya");
      expect(getRegistrationRouteForCountryCode("CI")).toBe("/register/cote-d-ivoire");
      expect(getRegistrationRouteForCountryCode("BW")).toBe("/register/botswana");
    });

    it("builds a route even for a country with no verified link yet — the page itself shows the honest fallback", () => {
      expect(getRegistrationRouteForCountryCode("ZW")).toBe("/register/zimbabwe");
      expect(getRegistrationRouteForCountryCode("CM")).toBe("/register/cameroon");
    });

    it("falls back to the bare /register picker when the business has no recognizable country yet", () => {
      expect(getRegistrationRouteForCountryCode(null)).toBe("/register");
      expect(getRegistrationRouteForCountryCode(undefined)).toBe("/register");
      expect(getRegistrationRouteForCountryCode("")).toBe("/register");
      expect(getRegistrationRouteForCountryCode("not-a-country")).toBe("/register");
    });
  });
});
