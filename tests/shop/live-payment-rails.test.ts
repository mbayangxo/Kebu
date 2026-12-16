import { afterEach, describe, expect, it, vi } from "vitest";
import { jokoRequestedButUnavailable, withLivePaymentRails } from "@/lib/shop/live-payment-rails";
import type { WebsiteDefinition } from "@/lib/create/website-schema";

const site = (preferJokoCheckout: boolean) =>
  ({
    title: "Shop",
    pages: [],
    seo: { siteTitle: "Shop", commerce: { preferJokoCheckout, acceptWhatsApp: true } },
  }) as unknown as WebsiteDefinition;

const commerceOf = (d: WebsiteDefinition) =>
  (d.seo as unknown as { commerce: { preferJokoCheckout: boolean; acceptWhatsApp: boolean } }).commerce;

afterEach(() => vi.unstubAllEnvs());

describe("JOKO is only offered when this server can complete it", () => {
  it("hides JOKO from visitors and refuses JOKO orders when JOKO is not connected", () => {
    vi.stubEnv("JOKO_API_BASE_URL", "");
    vi.stubEnv("JOKO_API_SECRET", "");
    const original = site(true);
    const served = withLivePaymentRails(original);
    expect(commerceOf(served).preferJokoCheckout).toBe(false);
    expect(commerceOf(served).acceptWhatsApp).toBe(true);
    // The owner's saved setting is not mutated.
    expect(commerceOf(original).preferJokoCheckout).toBe(true);
    expect(jokoRequestedButUnavailable("joko")).toBe(true);
    expect(jokoRequestedButUnavailable("whatsapp")).toBe(false);
  });

  it("treats whitespace-only credentials as not connected", () => {
    vi.stubEnv("JOKO_API_BASE_URL", "  ");
    vi.stubEnv("JOKO_API_SECRET", "key");
    expect(jokoRequestedButUnavailable("joko")).toBe(true);
  });

  it("leaves the shop exactly as saved when JOKO is connected", () => {
    vi.stubEnv("JOKO_API_BASE_URL", "https://joko.example/api");
    vi.stubEnv("JOKO_API_SECRET", "key");
    const original = site(true);
    expect(withLivePaymentRails(original)).toBe(original);
    expect(jokoRequestedButUnavailable("joko")).toBe(false);
  });

  it("does nothing for shops that never offered JOKO", () => {
    vi.stubEnv("JOKO_API_BASE_URL", "");
    const original = site(false);
    expect(withLivePaymentRails(original)).toBe(original);
  });
});

describe("merchant WhatsApp lookup tolerates partial published commerce", () => {
  it("does not throw when commerce has no merchantWhatsApp", async () => {
    const { resolveMerchantWhatsApp } = await import("@/lib/create/site-commerce");
    const def = { title: "S", pages: [] } as unknown as WebsiteDefinition;
    expect(() => resolveMerchantWhatsApp(def, { commerce: { verifyCheckoutEmail: true } } as never)).not.toThrow();
  });
});

describe("JOKO webhook address", () => {
  it("adds the Vercel bypass only on Preview with bypass enabled", async () => {
    const { jokoWebhookUrl } = await import("@/lib/joko/payments");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("VERCEL_AUTOMATION_BYPASS_SECRET", "s3cret");
    expect(jokoWebhookUrl("https://kebu.example/")).toBe("https://kebu.example/api/webhooks/joko");
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(jokoWebhookUrl("https://p.vercel.app")).toBe("https://p.vercel.app/api/webhooks/joko?x-vercel-protection-bypass=s3cret");
    vi.stubEnv("VERCEL_AUTOMATION_BYPASS_SECRET", "");
    expect(jokoWebhookUrl("https://p.vercel.app")).toBe("https://p.vercel.app/api/webhooks/joko");
  });
});
