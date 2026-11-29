import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Regression guard for a real bug: `app/components/create/public-shop-cart.tsx`
 * and `public-shop-order.tsx` are "use client" components rendered on every
 * live Kebu Shop site (via SiteRenderer). They used to import
 * `parseXofFromLabel` from `@/lib/shop/joko-order`, which also imports
 * `@/lib/joko/payments` — a server-only module that calls `node:crypto`
 * (`createHmac`, `timingSafeEqual`) at the top level.
 *
 * That dragged `node:crypto` into the browser bundle for every page with a
 * shop cart or order form, and webpack refuses to build it:
 *
 *   UnhandledSchemeError: Reading from "node:crypto" is not handled by
 *   plugins (Unhandled scheme).
 *
 * Confirmed live: `next dev` served a real 500 for
 * /create/demo/musician-maylecor-ksendr (which renders PublicShopCart) with
 * that import trace. The fix moved the pure `parseXofFromLabel` helper to
 * `@/lib/shop/cauris` (no server-only deps) and re-pointed both client
 * components there; `@/lib/shop/joko-order` still re-exports it for existing
 * server-side callers. This test fails again if either component — or any
 * other "use client" file under app/components/create — starts importing
 * from the server-tainted modules.
 */

const ROOT = join(__dirname, "..", "..");
const CREATE_COMPONENTS_DIR = join(ROOT, "app/components/create");

const FORBIDDEN_IMPORT_SOURCES = [
  "@/lib/joko/payments",
  "@/lib/shop/joko-order",
];

function isClientComponent(source: string): boolean {
  const firstStatement = source.trimStart().split("\n", 1)[0] ?? "";
  return /^["']use client["'];?$/.test(firstStatement.trim());
}

function importsFrom(source: string, moduleSpecifier: string): boolean {
  const escaped = moduleSpecifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`from\\s+["']${escaped}["']`);
  return re.test(source);
}

describe("public shop client components never import server-only Joko modules", () => {
  it("public-shop-cart.tsx and public-shop-order.tsx import parseXofFromLabel from the client-safe cauris module", () => {
    for (const file of ["public-shop-cart.tsx", "public-shop-order.tsx"]) {
      const source = readFileSync(join(CREATE_COMPONENTS_DIR, file), "utf8");
      expect(isClientComponent(source)).toBe(true);
      expect(importsFrom(source, "@/lib/shop/cauris")).toBe(true);
      for (const forbidden of FORBIDDEN_IMPORT_SOURCES) {
        expect(importsFrom(source, forbidden)).toBe(false);
      }
    }
  });

  it("no \"use client\" component under app/components/create imports the server-only Joko modules", () => {
    const offenders: string[] = [];
    for (const entry of readdirSync(CREATE_COMPONENTS_DIR, { withFileTypes: true })) {
      if (!entry.isFile() || !/\.tsx?$/.test(entry.name)) continue;
      const path = join(CREATE_COMPONENTS_DIR, entry.name);
      const source = readFileSync(path, "utf8");
      if (!isClientComponent(source)) continue;
      for (const forbidden of FORBIDDEN_IMPORT_SOURCES) {
        if (importsFrom(source, forbidden)) offenders.push(`${entry.name} -> ${forbidden}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
