import { expect, it } from "vitest";
import { isPublicMarketplaceShop } from "@/lib/shop/marketplace-visibility";

it("requires both public visibility and an open shop for marketplace sales", () => {
  const shop = { site_visibility: "public" as const, site_launch_at: null, site_password_enabled: false, seo: { commerce: { shopOpened: true } } };
  expect(isPublicMarketplaceShop(shop)).toBe(true);
  expect(isPublicMarketplaceShop({ ...shop, seo: {} })).toBe(false);
  expect(isPublicMarketplaceShop({ ...shop, site_visibility: "coming_soon" })).toBe(false);
});
