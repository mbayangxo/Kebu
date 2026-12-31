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

  // KEBU_LOCAL_SUPABASE_ORIGIN (queue item #15 / ledger D33): a real, narrow, explicitly
  // opted-in dev-only connect-src exception for a genuine local Postgres+Auth+Storage+REST
  // acceptance stack (plain HTTP, so the bare `https:` wildcard doesn't already cover it) —
  // never present in production, and absent entirely unless a developer/agent deliberately
  // sets it.
  test("absent this var, the policy is byte-identical to before it existed", () => {
    expect(contentSecurityPolicy("development", undefined)).toBe(contentSecurityPolicy("development", undefined, undefined));
  });
  test("development with the var set allows exactly that local origin in connect-src", () => {
    const csp = contentSecurityPolicy("development", undefined, "http://127.0.0.1:55321");
    expect(csp).toContain("connect-src 'self' blob: https: http://127.0.0.1:55321;");
  });
  test("production NEVER allows this exception, even if the env var is somehow set", () => {
    const csp = contentSecurityPolicy("production", "production", "http://127.0.0.1:55321");
    expect(csp).not.toContain("127.0.0.1");
  });
  test("without the var set, development's connect-src is unchanged from before", () => {
    const csp = contentSecurityPolicy("development", undefined);
    expect(csp).toContain("connect-src 'self' blob: https:;");
    expect(csp).not.toContain("127.0.0.1");
  });
  test("the local exception accepts only an exact loopback origin", () => {
    const dev = contentSecurityPolicy("development", undefined, "");
    expect(contentSecurityPolicy("development", undefined, "http://dev.example.test:54321")).toBe(dev);
    expect(contentSecurityPolicy("development", undefined, "http://127.0.0.1:54321/app")).toBe(dev);
  });

  // img-src/media-src need the identical local-origin exception connect-src already has: a
  // photo/audio/video uploaded to the local site-assets bucket (getPublicUrl(), plain HTTP)
  // fetches fine without it (connect-src already allows it) but silently fails to actually
  // render/play — reproduced live while uploading a real photo into the Cutout Collage
  // section against a real local Supabase stack (the browser's own CSP console error named
  // the exact blocked origin).
  test("development with the var set allows exactly that local origin in img-src and media-src too", () => {
    const csp = contentSecurityPolicy("development", undefined, "http://127.0.0.1:55321");
    expect(csp).toContain("img-src 'self' data: https: blob: http://127.0.0.1:55321;");
    expect(csp).toContain("media-src 'self' https: blob: http://127.0.0.1:55321;");
  });
  test("without the var set, img-src and media-src are unchanged from before", () => {
    const csp = contentSecurityPolicy("development", undefined);
    expect(csp).toContain("img-src 'self' data: https: blob:;");
    expect(csp).toContain("media-src 'self' https: blob:;");
  });
  test("production never allows the local origin in img-src or media-src, even if the env var is somehow set", () => {
    const csp = contentSecurityPolicy("production", "production", "http://127.0.0.1:55321");
    expect(csp).toContain("img-src 'self' data: https: blob:;");
    expect(csp).toContain("media-src 'self' https: blob:;");
  });
});
