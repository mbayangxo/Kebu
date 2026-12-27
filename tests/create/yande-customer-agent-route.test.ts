import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { loadSiteVisibility, hasSiteAccess, loadPublicDeployment, loadCustomerAgentProject, loadCustomerCatalog, yandeChat, yandeConfigured, aiRateLimit } =
  vi.hoisted(() => ({
    loadSiteVisibility: vi.fn(),
    hasSiteAccess: vi.fn(),
    loadPublicDeployment: vi.fn(),
    loadCustomerAgentProject: vi.fn(),
    loadCustomerCatalog: vi.fn(),
    yandeChat: vi.fn(),
    yandeConfigured: vi.fn(),
    aiRateLimit: vi.fn((): Response | null => null),
  }));

vi.mock("@/lib/create/site-visibility-access", () => ({ loadSiteVisibility, hasSiteAccess }));
vi.mock("@/lib/create/public-site-loader", () => ({ loadPublicDeployment }));
vi.mock("@/lib/yande/customer-knowledge", async () => {
  const actual = await vi.importActual<typeof import("@/lib/yande/customer-knowledge")>("@/lib/yande/customer-knowledge");
  return { ...actual, loadCustomerAgentProject, loadCustomerCatalog };
});
vi.mock("@/lib/yande/gateway", () => ({ yandeChat, yandeConfigured }));
vi.mock("@/lib/api-guard", () => ({ aiRateLimit }));
vi.mock("@supabase/supabase-js", () => ({ createClient: vi.fn(() => ({})) }));

import { POST } from "@/app/api/sites/[subdomain]/yande-customer/route";

const ask = (body: unknown, opts: { origin?: string; contentType?: string; subdomain?: string } = {}) => {
  const req = new NextRequest("https://kebu.test/api/sites/shea-shop/yande-customer", {
    method: "POST",
    headers: { origin: opts.origin ?? "https://kebu.test", "Content-Type": opts.contentType ?? "application/json" },
    body: JSON.stringify(body),
  });
  return POST(req, { params: Promise.resolve({ subdomain: opts.subdomain ?? "shea-shop" }) });
};

const publishedPublicSite = {
  status: "published",
  site_visibility: "public",
  site_password_enabled: false,
  site_launch_at: null,
  site_password_hash: null,
  site_visibility_message: null,
  title: "Shea Shop",
  published_at: new Date().toISOString(),
};

const deployment = {
  projectId: "11111111-1111-4111-8111-111111111111",
  subdomain: "shea-shop",
  publicPath: "/sites/shea-shop",
  publishedAt: new Date().toISOString(),
  definition: { title: "Shea Shop", pages: [{ slug: "home", title: "Home", sections: [] }] },
  seo: {},
  httpsUrl: "https://shea-shop.kebu.africa",
  customDomainUrl: null,
};

afterEach(() => { vi.unstubAllEnvs(); });
beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:54321");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "test-only");
  vi.clearAllMocks();
  aiRateLimit.mockReturnValue(null);
  yandeConfigured.mockReturnValue(true);
  loadSiteVisibility.mockResolvedValue(publishedPublicSite);
  loadPublicDeployment.mockResolvedValue(deployment);
  loadCustomerAgentProject.mockResolvedValue({ projectId: deployment.projectId, title: "Shea Shop", enabled: true });
  loadCustomerCatalog.mockResolvedValue([{ name: "Shea Butter", description: "Raw.", priceLabel: "3,000 XOF" }]);
  yandeChat.mockResolvedValue({ reply: "We ship in 2-5 days.", model: "claude-sonnet-5-5", inputTokens: 1, outputTokens: 1 });
});

describe("Yande Customer Agent site route", () => {
  it("rejects a cross-origin or non-JSON request before touching anything else", async () => {
    expect((await ask({ message: "Hi" }, { origin: "https://evil.test" })).status).toBe(403);
    expect((await ask({ message: "Hi" }, { contentType: "text/plain" })).status).toBe(403);
    expect(aiRateLimit).not.toHaveBeenCalled();
  });

  it("rate-limits before doing any real work", async () => {
    aiRateLimit.mockReturnValueOnce(new Response("", { status: 429 }));
    const res = await ask({ message: "Hi" });
    expect(res.status).toBe(429);
    expect(yandeConfigured).not.toHaveBeenCalled();
  });

  it("503s when Yande is not configured", async () => {
    yandeConfigured.mockReturnValue(false);
    const res = await ask({ message: "Hi" });
    expect(res.status).toBe(503);
    expect(loadSiteVisibility).not.toHaveBeenCalled();
  });

  it("404s an invalid subdomain without a DB call", async () => {
    const res = await ask({ message: "Hi" }, { subdomain: "Not Valid!" });
    expect(res.status).toBe(404);
    expect(loadSiteVisibility).not.toHaveBeenCalled();
  });

  it("404s when the site doesn't exist or isn't published", async () => {
    loadSiteVisibility.mockResolvedValue(null);
    expect((await ask({ message: "Hi" })).status).toBe(404);
    loadSiteVisibility.mockResolvedValue({ ...publishedPublicSite, status: "draft" });
    expect((await ask({ message: "Hi" })).status).toBe(404);
  });

  it("503s cleanly (never fabricates a reply) when the visibility lookup itself throws", async () => {
    loadSiteVisibility.mockRejectedValue(new Error("db down"));
    const res = await ask({ message: "Hi" });
    expect(res.status).toBe(503);
    expect(yandeChat).not.toHaveBeenCalled();
  });

  it("403s a private site for a visitor without a valid access cookie", async () => {
    loadSiteVisibility.mockResolvedValue({ ...publishedPublicSite, site_visibility: "private", site_password_hash: "hash" });
    hasSiteAccess.mockResolvedValue(false);
    const res = await ask({ message: "Hi" });
    expect(res.status).toBe(403);
    expect(yandeChat).not.toHaveBeenCalled();
  });

  it("allows a private site for a visitor who already holds a valid access cookie", async () => {
    loadSiteVisibility.mockResolvedValue({ ...publishedPublicSite, site_visibility: "private", site_password_hash: "hash" });
    hasSiteAccess.mockResolvedValue(true);
    const res = await ask({ message: "Hi", history: [] });
    expect(res.status).toBe(200);
  });

  it("404s when the merchant has not turned the agent on", async () => {
    loadCustomerAgentProject.mockResolvedValue({ projectId: deployment.projectId, title: "Shea Shop", enabled: false });
    const res = await ask({ message: "Hi" });
    expect(res.status).toBe(404);
    expect(yandeChat).not.toHaveBeenCalled();
  });

  it("404s when there is no live deployment to read FAQ/policy content from", async () => {
    loadPublicDeployment.mockResolvedValue(null);
    const res = await ask({ message: "Hi" });
    expect(res.status).toBe(404);
  });

  it("rejects an invalid or oversized body", async () => {
    expect((await ask({ message: "" })).status).toBe(400);
    expect((await ask({ message: "a".repeat(5_000) })).status).toBe(400);
    expect((await ask({ message: "Hi", history: [{ role: "system", content: "bad role" }] })).status).toBe(400);
  });

  it("answers for real through the shared gateway, grounded in the real catalog and the published definition", async () => {
    const res = await ask({ message: "How long is delivery?", history: [] });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reply: "We ship in 2-5 days." });
    expect(loadCustomerCatalog).toHaveBeenCalledWith(expect.anything(), deployment.projectId);
    expect(yandeChat).toHaveBeenCalledWith(
      expect.objectContaining({
        feature: "customer_agent",
        userId: null,
        userMessage: "How long is delivery?",
        systemPrompt: expect.stringContaining("Shea Butter (3,000 XOF): Raw."),
      }),
    );
  });

  it("502s cleanly when the gateway fails, never fabricating a reply", async () => {
    yandeChat.mockRejectedValue(new Error("private provider detail"));
    const res = await ask({ message: "Hi", history: [] });
    expect(res.status).toBe(502);
    expect(await res.text()).not.toContain("private provider detail");
  });
});
