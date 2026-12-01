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
    const again = mergeSiteCommerce({ assistantEnabled: true }, saved);
    expect(again.cartRecoveryMode).toBe("manual");
  });
});

describe("site commerce — Yande assistant settings (features 2 & 3)", () => {
  it("defaults to disabled with sane fallbacks", () => {
    const commerce = mergeSiteCommerce({});
    expect(commerce.assistantEnabled).toBe(false);
    expect(commerce.assistantForwardChannel).toBe("email");
    expect(commerce.assistantMailboxId).toBe("");
    expect(commerce.assistantDepartmentRoutes).toEqual([]);
    expect(commerce.assistantEscalationKeywords.length).toBeGreaterThan(0);
  });

  it("round-trips department routes and forward channel through merge", () => {
    const saved = mergeSiteCommerce({
      assistantEnabled: true,
      assistantForwardChannel: "both",
      assistantMailboxId: "11111111-1111-4111-8111-111111111111",
      assistantDepartmentRoutes: [
        { keyword: "shipping", mailboxId: "22222222-2222-4222-8222-222222222222" },
      ],
    });
    expect(saved.assistantEnabled).toBe(true);
    expect(saved.assistantForwardChannel).toBe("both");
    expect(saved.assistantDepartmentRoutes).toEqual([
      { keyword: "shipping", mailboxId: "22222222-2222-4222-8222-222222222222" },
    ]);

    // Merging an unrelated change preserves the previously saved routes.
    const again = mergeSiteCommerce({ assistantGreeting: "Hi there" }, saved);
    expect(again.assistantDepartmentRoutes).toEqual(saved.assistantDepartmentRoutes);
    expect(again.assistantMailboxId).toBe(saved.assistantMailboxId);
  });

  it("caps department routes at 10 entries", () => {
    const routes = Array.from({ length: 12 }, (_, i) => ({ keyword: `k${i}`, mailboxId: "11111111-1111-4111-8111-111111111111" }));
    const result = mergeSiteCommerce({ assistantDepartmentRoutes: routes });
    // zod .max(10) rejects the whole field on a safeParse inside mergeSiteCommerce,
    // so it falls back to the base (empty) rather than silently truncating.
    expect(result.assistantDepartmentRoutes.length).toBeLessThanOrEqual(10);
  });
});
