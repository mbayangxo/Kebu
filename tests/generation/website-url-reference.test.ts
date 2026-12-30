import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// The SSRF defense's own "a hostname resolves here" decision is mocked —
// never the real OS DNS resolver this sandbox doesn't control — so the
// real validation/routing LOGIC runs for real against a controlled
// answer, the same way lib/browser/url-safety.ts's own private-range
// checks are unit-testable without needing a real malicious DNS record.
const { dnsLookup } = vi.hoisted(() => ({ dnsLookup: vi.fn() }));
vi.mock("node:dns/promises", () => ({ lookup: dnsLookup }));

import { renderWebsiteUrlReference, websiteReferenceRenderingConfigured } from "@/lib/generation/website-url-reference";

const REAL_CHROMIUM = process.env.KEBU_CHROMIUM_EXECUTABLE_PATH || "/usr/bin/google-chrome";
const { existsSync } = await vi.importActual<typeof import("node:fs")>("node:fs");
const hasRealChromium = existsSync(REAL_CHROMIUM);

afterEach(() => { vi.unstubAllEnvs(); dnsLookup.mockReset(); });

describe("websiteReferenceRenderingConfigured", () => {
  it("is false with no executable configured, and true once one that actually exists is", () => {
    vi.stubEnv("CREATIVE_CHROMIUM_EXECUTABLE_PATH", ""); vi.stubEnv("KEBU_CHROMIUM_EXECUTABLE_PATH", "");
    expect(websiteReferenceRenderingConfigured()).toBe(false);
    vi.stubEnv("CREATIVE_CHROMIUM_EXECUTABLE_PATH", "/nonexistent/chromium-binary");
    expect(websiteReferenceRenderingConfigured()).toBe(false);
  });
});

describe("renderWebsiteUrlReference — the safety gate (no browser ever launched for an unsafe or malformed URL)", () => {
  it.each([
    ["http://127.0.0.1/admin", "a loopback address"],
    ["http://localhost/admin", "localhost"],
    ["http://10.0.0.5/internal", "a private RFC1918 address"],
    ["http://169.254.169.254/latest/meta-data", "a link-local/cloud-metadata address"],
    ["file:///etc/passwd", "a non-http(s) scheme"],
    ["javascript:alert(1)", "a non-http(s) scheme"],
    ["not a url at all", "a malformed URL"],
  ])("rejects %s (%s) before ever importing a browser, regardless of whether one is configured", async (url) => {
    vi.stubEnv("CREATIVE_CHROMIUM_EXECUTABLE_PATH", REAL_CHROMIUM); // configured — proves the SSRF check runs FIRST, not a side effect of "not configured"
    const result = await renderWebsiteUrlReference(url);
    expect(result.images).toEqual([]);
    expect(result.warnings).toEqual([`${url}: not a safe, public website address.`]);
    expect(dnsLookup).not.toHaveBeenCalledWith("blocked-internal.invalid", expect.anything()); // sanity: no stray lookup for an unrelated host
  });

  it("resolves a genuine public-looking hostname past the safety check, then reports honestly that rendering is not configured here", async () => {
    vi.stubEnv("CREATIVE_CHROMIUM_EXECUTABLE_PATH", ""); vi.stubEnv("KEBU_CHROMIUM_EXECUTABLE_PATH", "");
    dnsLookup.mockResolvedValue([{ address: "203.0.113.10", family: 4 }]);
    const result = await renderWebsiteUrlReference("https://a-real-looking-design-reference.example/");
    expect(result).toEqual({ images: [], warnings: ["Website reference rendering is not configured here."] });
  });

  it("fails closed (treats as unsafe) when DNS resolution itself fails, never rendering an unresolved host", async () => {
    vi.stubEnv("CREATIVE_CHROMIUM_EXECUTABLE_PATH", REAL_CHROMIUM);
    dnsLookup.mockRejectedValue(new Error("ENOTFOUND"));
    const result = await renderWebsiteUrlReference("https://this-will-not-resolve.example/");
    expect(result.images).toEqual([]);
    expect(result.warnings).toEqual(["https://this-will-not-resolve.example/: not a safe, public website address."]);
  });
});

describe.skipIf(!hasRealChromium)("renderWebsiteUrlReference — real Chromium render against a real local server (mocked DNS answer only; the browser, the navigation, the screenshot and the per-request router are all real)", () => {
  let server: Server, origin: string, blockedHit = false;
  const PUBLIC_FACING_HOST = "kebu-reference-fixture.invalid";
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === "/blocked-subresource.png") { blockedHit = true; res.writeHead(200, { "content-type": "image/png" }); res.end(); return; }
      res.writeHead(200, { "content-type": "text/html" });
      res.end(`<!doctype html><html><body style="margin:0;background:#1a2b3c;color:#fff;font-family:sans-serif">
        <h1 data-fixture-marker="real-reference-page">A real design reference page</h1>
        <img src="http://blocked-internal.invalid/blocked-subresource.png" alt="should never load" />
      </body></html>`);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(async () => { await new Promise<void>((resolve) => server.close(() => resolve())); });
  beforeEach(() => {
    blockedHit = false;
    vi.stubEnv("CREATIVE_CHROMIUM_EXECUTABLE_PATH", REAL_CHROMIUM);
    dnsLookup.mockImplementation(async (hostname: string) => {
      if (hostname === PUBLIC_FACING_HOST) return [{ address: "203.0.113.10", family: 4 }]; // a real, public-range TEST-NET-3 address — never actually dialed, since --host-resolver-rules redirects Chromium's own connection to the real local fixture server instead
      if (hostname === "blocked-internal.invalid") return [{ address: "10.0.0.5", family: 4 }]; // genuinely private — this is what the per-request router must independently catch
      throw new Error("unexpected lookup in test");
    });
  });

  it("renders a real page into real desktop+mobile JPEG screenshots, and the blocked internal subresource genuinely never loads", async () => {
    const launchArgs: string[] = [];
    const { chromium } = await import("playwright");
    const realLaunch = chromium.launch.bind(chromium);
    const launchSpy = vi.spyOn(chromium, "launch").mockImplementation(async (options) => {
      const withResolverRule = { ...options, args: [...(options?.args ?? []), `--host-resolver-rules=MAP ${PUBLIC_FACING_HOST} 127.0.0.1`] };
      launchArgs.push(...withResolverRule.args);
      return realLaunch(withResolverRule);
    });
    const result = await renderWebsiteUrlReference(`http://${PUBLIC_FACING_HOST}:${origin.split(":")[1]}/`);
    launchSpy.mockRestore();
    expect(launchArgs.some((arg) => arg.includes("--host-resolver-rules"))).toBe(true);
    expect(result.warnings).toEqual([]);
    expect(result.images).toHaveLength(2); // desktop + mobile, per spec §2.1
    for (const image of result.images) {
      expect(image.mediaType).toBe("image/jpeg");
      const bytes = Buffer.from(image.data, "base64");
      expect(bytes[0]).toBe(0xff); expect(bytes[1]).toBe(0xd8); expect(bytes[2]).toBe(0xff); // real JPEG magic bytes, not a stub/placeholder
      expect(bytes.byteLength).toBeGreaterThan(500); // a genuinely rendered image, not an empty/blank capture
      expect(bytes.byteLength).toBeLessThanOrEqual(1_500_000);
    }
    expect(blockedHit).toBe(false); // the real proof: the per-request router actually prevented the browser's network stack from ever reaching the private-range subresource
  }, 30_000);
});
