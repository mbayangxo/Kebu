import { describe, expect, test } from "vitest";
import { contentSecurityPolicy } from "@/lib/security/content-security-policy";

describe("content security policy", () => {
  test("production keeps the strict script policy without the preview toolbar", () => {
    const csp = contentSecurityPolicy("production", "production");
    expect(csp).toContain("script-src 'self' 'unsafe-inline';");
    expect(csp).not.toContain("vercel.live");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toContain("frame-src");
    expect(csp).toContain("connect-src 'self' blob: https:;");
  });
  test("preview deployments allow only Vercel's review toolbar origin", () => {
    const csp = contentSecurityPolicy("production", "preview");
    expect(csp).toContain("script-src 'self' 'unsafe-inline' https://vercel.live;");
    expect(csp).toContain("frame-src 'self' https://vercel.live;");
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).toContain("frame-ancestors 'self'");
  });
  test("local development keeps eval for the dev server", () => {
    expect(contentSecurityPolicy("development", undefined)).toContain("'unsafe-eval'");
  });
  test("local development allows Vercel Analytics' dev-mode debug script origin", () => {
    const csp = contentSecurityPolicy("development", undefined);
    expect(csp).toContain("https://va.vercel-scripts.com");
  });
  test("production never allows the analytics debug-script origin", () => {
    const csp = contentSecurityPolicy("production", "production");
    expect(csp).not.toContain("va.vercel-scripts.com");
  });
});
