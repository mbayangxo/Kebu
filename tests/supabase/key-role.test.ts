import { describe, expect, it } from "vitest";
import { supabaseKeyRole } from "@/lib/supabase/key-role";
import { supabaseKeyRole as supabaseKeyRoleBrowser } from "@/lib/supabase/key-role-browser";

function fakeJwt(role: string): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ role })).toString("base64url");
  return `${header}.${payload}.fakesignature`;
}

describe("supabaseKeyRole", () => {
  it("classifies missing/placeholder keys", () => {
    expect(supabaseKeyRole(undefined)).toBe("missing");
    expect(supabaseKeyRole("placeholder")).toBe("missing");
  });

  it("decodes the legacy JWT anon/service_role keys", () => {
    expect(supabaseKeyRole(fakeJwt("anon"))).toBe("anon");
    expect(supabaseKeyRole(fakeJwt("service_role"))).toBe("service_role");
    expect(supabaseKeyRole(fakeJwt("authenticated"))).toBe("invalid");
  });

  it("recognizes the modern sb_publishable_/sb_secret_ key formats, which are not JWTs", () => {
    // Real-shaped (not a real secret): Supabase's modern publishable keys carry no
    // dots and no JWT payload at all — the old code treated every one of these as
    // "invalid" for both roles, which is the exact bug this test guards against.
    expect(supabaseKeyRole("sb_publishable_zlmTHVp9I2QfRixEJPbkAA_DTRLORn3")).toBe("anon");
    expect(supabaseKeyRole("sb_secret_someRandomOpaqueTokenValue")).toBe("service_role");
  });

  it("still reports invalid for a real garbage value", () => {
    expect(supabaseKeyRole("not-a-key-at-all")).toBe("invalid");
    expect(supabaseKeyRole("only.one.dot.too.many")).toBe("invalid");
  });
});

describe("supabaseKeyRole (browser copy, key-role-browser.ts)", () => {
  it("recognizes the modern key formats too, same as the server-side helper", () => {
    expect(supabaseKeyRoleBrowser("sb_publishable_zlmTHVp9I2QfRixEJPbkAA_DTRLORn3")).toBe("anon");
    expect(supabaseKeyRoleBrowser("sb_secret_someRandomOpaqueTokenValue")).toBe("service_role");
    expect(supabaseKeyRoleBrowser(undefined)).toBe("missing");
    expect(supabaseKeyRoleBrowser("not-a-key-at-all")).toBe("invalid");
  });
});
