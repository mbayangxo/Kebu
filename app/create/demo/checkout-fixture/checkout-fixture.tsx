"use client";

import { DataModeProvider } from "@/app/components/create/data-mode-provider";
import { PublicShopOrder } from "@/app/components/create/public-shop-order";
import { PublicShopCart } from "@/app/components/create/public-shop-cart";
import { ShopOrdersPanel } from "@/app/components/shop/shop-orders-panel";
import { PosApp } from "@/app/pos/[businessId]/pos-app";
import type { SiteCommerce } from "@/lib/create/site-commerce";

export const FIXTURE_IDS = {
  physical: "11111111-1111-4111-8111-111111111111",
  ebook: "22222222-2222-4222-8222-222222222222",
  meal: "33333333-3333-4333-8333-333333333333",
  project: "44444444-4444-4444-8444-444444444444",
  business: "55555555-5555-4555-8555-555555555555",
};

const commerce = { paymentMethods: ["whatsapp"] } as unknown as SiteCommerce;
const restaurant = { paymentMethods: ["whatsapp"], orderTypesEnabled: ["delivery", "pickup"] } as unknown as SiteCommerce;

export function CheckoutFixture() {
  return (
    <DataModeProvider>
      <main data-fixture="checkout" className="mx-auto max-w-3xl space-y-8 p-4">
        <section data-testid="buy-physical" className="rounded-xl border p-4">
          <h2 className="font-bold">Shea butter (physical)</h2>
          <PublicShopOrder subdomain="fixture-shop" productId={FIXTURE_IDS.physical} productName="Shea butter" productPrice="3 000 XOF" commerce={commerce} orderStyle="minimal" />
        </section>
        <section data-testid="buy-digital" className="rounded-xl border p-4">
          <h2 className="font-bold">Wolof cookbook (PDF)</h2>
          <PublicShopOrder subdomain="fixture-shop" productId={FIXTURE_IDS.ebook} productName="Wolof cookbook" productPrice="2 000 XOF" commerce={commerce} orderStyle="minimal" />
        </section>
        <section data-testid="buy-meal" className="rounded-xl border p-4">
          <h2 className="font-bold">Thiéboudienne (restaurant)</h2>
          <PublicShopOrder subdomain="fixture-shop" productId={FIXTURE_IDS.meal} productName="Thiéboudienne" productPrice="2 500 XOF" commerce={restaurant} />
        </section>
        <section data-testid="cart">
          <PublicShopCart subdomain="fixture-shop" commerce={commerce} />
        </section>
        <section data-testid="orders" className="rounded-xl border p-2">
          <ShopOrdersPanel projectId={FIXTURE_IDS.project} embedded />
        </section>
        <section data-testid="pos" className="rounded-xl border p-2">
          <PosApp businessId={FIXTURE_IDS.business} />
        </section>
      </main>
    </DataModeProvider>
  );
}
