import { describe, expect, it } from "vitest";
import {
  GOVERNMENT_REGISTRATION_LINKS,
  getGovernmentRegistrationLink,
} from "@/lib/kebu-id/government-registration-links";
import { AFRICAN_COUNTRY_CODES } from "@/lib/kebu-id/schemas";

describe("government registration links", () => {
  it("keys every entry by its own countryCode, uppercase, and a known African code", () => {
    for (const [key, entry] of Object.entries(GOVERNMENT_REGISTRATION_LINKS)) {
      expect(key).toBe(entry.countryCode);
      expect(key).toBe(key.toUpperCase());
      expect((AFRICAN_COUNTRY_CODES as readonly string[]).includes(key)).toBe(true);
    }
  });

  it("never presents a guessed or unverified entry as a real link — verified=true requires a real https URL, verified=false requires url:null", () => {
    for (const entry of Object.values(GOVERNMENT_REGISTRATION_LINKS)) {
      if (entry.verified) {
        expect(entry.url).toBeTruthy();
        expect(() => new URL(entry.url as string)).not.toThrow();
        expect(new URL(entry.url as string).protocol).toBe("https:");
      } else {
        expect(entry.url).toBeNull();
      }
      // Every row must carry a citable reason either way — never a bare placeholder.
      expect(entry.sourceNote.trim().length).toBeGreaterThan(10);
      expect(entry.authorityName.trim().length).toBeGreaterThan(0);
    }
  });

  it("covers Senegal with the APIX portal (the country this slice's legal-structure module actually supports)", () => {
    const sn = getGovernmentRegistrationLink("SN");
    expect(sn?.verified).toBe(true);
    expect(sn?.url).toBe("https://www.investinsenegal.com");
  });

  it("honestly marks countries with no confirmed portal as not verified, not guessed", () => {
    for (const code of ["CM", "CD", "MZ", "ZW"]) {
      const entry = getGovernmentRegistrationLink(code);
      expect(entry?.verified).toBe(false);
      expect(entry?.url).toBeNull();
    }
  });

  it("looks up case-insensitively and trims whitespace", () => {
    expect(getGovernmentRegistrationLink("sn")?.countryCode).toBe("SN");
    expect(getGovernmentRegistrationLink(" ng ")?.countryCode).toBe("NG");
  });

  it("returns null for an unknown or empty country code rather than fabricating one", () => {
    expect(getGovernmentRegistrationLink("ZZ")).toBeNull();
    expect(getGovernmentRegistrationLink("")).toBeNull();
  });
});
