import { describe, expect, it } from "vitest";
import { mergeSiteCommerce } from "@/lib/create/site-commerce";

describe("site commerce — abandoned-cart recovery mode (feature 1)", () => {
  it("defaults to automatic, preserving today's cron behavior for existing shops", () => {
    expect(mergeSiteCommerce({}).cartRecoveryMode).toBe("automatic");
  });

  it("persists a manual choice through merge", () => {
    const saved = mergeSiteCommerce({ cartRecoveryMode: "manual" });
    expect(saved.cartRecoveryMode).toBe("manual");
    // A later unrelated partial save must not reset it back to automatic.
    const again = mergeSiteCommerce({ shopCurrency: "XOF" }, saved);
    expect(again.cartRecoveryMode).toBe("manual");
  });
});
