import { describe, expect, it } from "vitest";
import { createRfqSchema } from "@/lib/b2b/rfq";
import { completeBatchSchema, createBatchSchema } from "@/lib/business/manufacturing";

const id = "23077601-6b39-4f13-85dc-45af11fa9502";
const offer = { buyerBusinessId: id, sellerKebuId: "supplier", product: "Jar", quantity: 100,
  targetPriceMinor: 75000, currency: "XOF", terms: "Delivered to Dakar" };
const manufacturing = { mode: "Packaging only", specification: "300 ml glass jars", packaging: "Matte blue lids",
  sample: true, proof: true, negotiateMinimum: true };

describe("Production requests", () => {
  it("preserves regular offers", () => expect(createRfqSchema.parse(offer)).toEqual(offer));
  it("puts all requested terms into the persisted offer", () => {
    const result = createRfqSchema.parse({ ...offer, manufacturing });
    for (const value of ["Packaging only", "300 ml", "blue lids", "physical sample", "artwork", "minimum order", offer.terms]) {
      expect(result.terms).toContain(value);
    }
  });
  it("rejects incomplete briefs, unrecognized decisions and combined overflow", () => {
    for (const extra of [{ packaging: "   " }, { proof: "no" }, { approved: true }, { mode: "unknown" }]) {
      expect(createRfqSchema.safeParse({ ...offer, manufacturing: { ...manufacturing, ...extra } }).success).toBe(false);
    }
    expect(createRfqSchema.safeParse({ ...offer, manufacturing, terms: "a".repeat(1950) }).success).toBe(false);
  });
  it("validates calendar dates for both scheduling and finished lots", () => {
    for (const date of ["2026-02-29", "2028-02-29"]) {
      const valid = date.startsWith("2028");
      expect(createBatchSchema.safeParse({ batchDate: date, locationId: id, recipeVersionId: id,
        batchCode: "A1", plannedQuantity: 10, unit: "jars" }).success).toBe(valid);
      expect(completeBatchSchema.safeParse({ batchId: id, actualYieldQuantity: 10,
        outputLotCode: "B1", expiresAt: date }).success).toBe(valid);
    }
  });
});
