import { describe, expect, it } from "vitest";
import { brandKitSchema, brandKitToSeoPatch, brandKitToTheme, type BrandKitRow } from "@/lib/studio/brand-kit";

function row(overrides: Partial<BrandKitRow> = {}): BrandKitRow {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    owner_id: "22222222-2222-2222-2222-222222222222",
    business_id: null,
    name: "Brand kit",
    logo_url: "",
    primary_color: "#0F0D33",
    accent_color: "#E05A2B",
    background_color: "#FAFAF8",
    text_color: "#0F0D33",
    font_display: "Fraunces",
    font_body: "system-ui",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

describe("brandKitSchema", () => {
  it("fills in product defaults for a minimal input", () => {
    const parsed = brandKitSchema.parse({});
    expect(parsed.name).toBe("Brand kit");
    expect(parsed.primaryColor).toBe("#0F0D33");
    expect(parsed.isDefault).toBe(false);
    expect(parsed.logos).toEqual([]);
    expect(parsed.approvedAssetIds).toEqual([]);
    expect(parsed.businessId).toBeUndefined();
  });

  it("accepts a same-origin asset path for the logo, not only an absolute URL", () => {
    const parsed = brandKitSchema.parse({ logoUrl: "/templates/maylecor/logo.png" });
    expect(parsed.logoUrl).toBe("/templates/maylecor/logo.png");
  });

  it("rejects a logo URL that is neither a parseable URL nor a site-relative path", () => {
    const result = brandKitSchema.safeParse({ logoUrl: "not a url, no leading slash" });
    expect(result.success).toBe(false);
  });

  it("caps approvedAssetIds at its schema limit (200)", () => {
    const uuid = (i: number) => `00000000-0000-4000-8${String(i).padStart(3, "0")}-${String(i).padStart(12, "0")}`;
    const ids = Array.from({ length: 201 }, (_, i) => uuid(i));
    expect(brandKitSchema.safeParse({ approvedAssetIds: ids }).success).toBe(false);
    expect(brandKitSchema.safeParse({ approvedAssetIds: ids.slice(0, 200) }).success).toBe(true);
  });

  it("validates businessId as a uuid or null, never an arbitrary string", () => {
    expect(brandKitSchema.safeParse({ businessId: "not-a-uuid" }).success).toBe(false);
    expect(brandKitSchema.safeParse({ businessId: null }).success).toBe(true);
    expect(brandKitSchema.safeParse({ businessId: "33333333-3333-4333-8333-333333333333" }).success).toBe(true);
  });
});

describe("brandKitToTheme", () => {
  it("maps a brand kit row onto the website theme's color and font fields", () => {
    const theme = brandKitToTheme(row({ primary_color: "#111111", accent_color: "#E9006B", font_display: "Oswald" }));
    expect(theme.primary).toBe("#111111");
    expect(theme.accent).toBe("#E9006B");
    expect(theme.fontDisplay).toBe("Oswald");
  });
});

describe("brandKitToSeoPatch", () => {
  it("uses the brand kit's logo as both the favicon and social share image when one is set", () => {
    const patch = brandKitToSeoPatch(row({ logo_url: "https://example.com/logo.png" }));
    expect(patch.faviconUrl).toBe("https://example.com/logo.png");
    expect(patch.ogImageUrl).toBe("https://example.com/logo.png");
  });

  it("patches nothing when the brand kit has no logo", () => {
    const patch = brandKitToSeoPatch(row({ logo_url: "" }));
    expect(patch).toEqual({});
  });
});
