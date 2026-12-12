import { describe, expect, it } from "vitest";
import { businessCategorySchema, AFRICAN_COUNTRY_CODES } from "@/lib/kebu-id/schemas";
import { STORE_ONBOARDING_CATEGORIES, STORE_ONBOARDING_REGIONS_SN } from "@/lib/business/store-onboarding-constants";

/**
 * /store/onboard and /shop/sell both render these shared option lists and
 * both submit to the real storeOnboardingSchema (lib/business/store-onboarding.ts),
 * which in turn validates `category` through businessCategorySchema. If
 * either list ever drifted from what the real schema accepts, a seller
 * could pick an option in the UI that the server then rejects — this
 * regression guard catches that drift immediately instead of at runtime.
 */
describe("Shared store-onboarding UI constants stay in sync with the real validators", () => {
  it("every offered category is accepted by the real businessCategorySchema", () => {
    for (const category of STORE_ONBOARDING_CATEGORIES) {
      expect(businessCategorySchema.safeParse(category).success).toBe(true);
    }
  });

  it("offers exactly the categories the schema accepts — no missing, no extra", () => {
    expect(new Set(STORE_ONBOARDING_CATEGORIES)).toEqual(new Set(businessCategorySchema.options));
  });

  it("every offered region is a non-empty, real-looking place name", () => {
    expect(STORE_ONBOARDING_REGIONS_SN.length).toBeGreaterThan(0);
    for (const region of STORE_ONBOARDING_REGIONS_SN) {
      expect(region.trim().length).toBeGreaterThan(0);
    }
    expect(new Set(STORE_ONBOARDING_REGIONS_SN).size).toBe(STORE_ONBOARDING_REGIONS_SN.length);
  });

  it("SN (Senegal) is a real supported African country code for the hardcoded SN onboarding flow", () => {
    expect((AFRICAN_COUNTRY_CODES as readonly string[]).includes("SN")).toBe(true);
  });
});
