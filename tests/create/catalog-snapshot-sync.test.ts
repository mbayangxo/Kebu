import { describe, expect, it } from "vitest";
import { mergeCatalogProductsIntoSnapshot } from "@/lib/create/persist-site";
import type { WebsiteDefinition } from "@/lib/create/website-schema";

/**
 * Regression: found via a real end-to-end signup -> build -> publish -> guest
 * browser journey (not a mocked fixture) — a real founder who adds a product
 * through the real Shop admin, and whose "Products / shop" section is already
 * correctly synced with it (lib/create/sync-catalog-to-sections.ts), lost that
 * product's real add-to-cart/checkout button the moment they published. Publish
 * rebuilds the snapshot from the DB (buildSnapshotFromDb -> this function), which
 * used to re-derive `items` from `project_products` without ever selecting `id`,
 * so every published item's `productId` came back `undefined` — and
 * PublicProductActions (app/components/create/site-renderer.tsx) only renders the
 * real cart/checkout UI when `item.productId` is set; without it, a published
 * site silently falls back to a bare WhatsApp-order link for every product, with
 * no error anywhere. This is the one place that fetches the catalog a second time
 * at publish, so no isolated fixture (which always pre-seeds already-correct
 * section props) had ever exercised a real publish of a catalog-linked section.
 */

type Row = Record<string, unknown>;

function fakeSupabase(products: Row[], variants: Row[]) {
  return {
    from(table: string) {
      const rows = table === "project_products" ? products : table === "project_product_variants" ? variants : [];
      const chain = {
        _rows: rows as Row[],
        select() {
          return chain;
        },
        eq() {
          return chain;
        },
        in() {
          return chain;
        },
        order() {
          return Promise.resolve({ data: chain._rows, error: null });
        },
      };
      return chain;
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

const baseDef: WebsiteDefinition = {
  schemaVersion: "website-v1",
  title: "Grossiste Fixture",
  theme: {} as WebsiteDefinition["theme"],
  pages: [
    {
      slug: "home",
      title: "Home",
      sections: [
        { id: "hero-1", type: "hero", props: { heading: "Hi", subheading: "" } },
        { id: "products-1", type: "products", props: { heading: "Shop", items: [] } },
      ],
    },
  ],
};

describe("mergeCatalogProductsIntoSnapshot", () => {
  it("carries productId into the published products section so the real cart UI can render", async () => {
    const supabase = fakeSupabase(
      [
        {
          id: "prod-1",
          project_id: "p1",
          business_id: null,
          name: "Carton de 24 — Serviettes",
          description: "",
          price_label: "15,000 XOF / carton",
          image_url: "",
          whatsapp_order_message: "",
          sort_order: 0,
          is_active: true,
          has_variants: false,
          is_subscription: false,
          subscription_interval: null,
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
        },
      ],
      [],
    );

    const merged = await mergeCatalogProductsIntoSnapshot(supabase, "p1", baseDef);
    const section = merged.pages[0]!.sections.find((s) => s.type === "products");
    const items = (section!.props as { items: { productId?: string; name: string }[] }).items;
    expect(items).toHaveLength(1);
    expect(items[0]!.productId).toBe("prod-1");
    expect(items[0]!.name).toBe("Carton de 24 — Serviettes");
  });

  it("returns the definition unchanged when the project has no active catalog products", async () => {
    const supabase = fakeSupabase([], []);
    const merged = await mergeCatalogProductsIntoSnapshot(supabase, "p1", baseDef);
    expect(merged).toBe(baseDef);
  });
});
