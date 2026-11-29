import { test, expect } from "playwright/test";

/**
 * The actual-purchase test: real browser, real generated Kebu Shop site,
 * real checkout API route, real database write. Run twice against two
 * different seeded sites (scripts/verify-shop-purchase-local-ui.mjs seeds
 * both before this spec runs).
 */
const sites = [
  { subdomain: "maylecor-boutique-qa", product: "Sérum Éclat", phone: "221700111001" },
  { subdomain: "ksendr-store-qa", product: "Kit Rituel", phone: "221700111002" },
];

for (const site of sites) {
  test(`complete real purchase on ${site.subdomain}`, async ({ page }) => {
    // 1. Browse the product on the real generated shop site.
    await page.goto(`/sites/${site.subdomain}`);
    await expect(page.getByRole("heading", { name: site.product })).toBeVisible({ timeout: 15000 });

    // 2. Add to cart (real client-side cart, real "Add to cart" action).
    await page.locator(".kebu-shop-add-cart").first().click();

    // 3. Open the cart.
    await page.locator(".kebu-shop-cart-fab").click();
    const cart = page.getByRole("dialog", { name: "Shopping cart" });
    await expect(cart).toBeVisible();
    await expect(cart.getByText(site.product)).toBeVisible();

    // 4. Fill the real checkout form.
    await cart.getByPlaceholder("Your name").fill("QA Buyer");
    await cart.getByPlaceholder("WhatsApp / phone (for delivery texts)").fill(site.phone);

    // 5. Submit — real POST to /api/public/sites/[subdomain]/cart/checkout.
    const response = page.waitForResponse(
      (res) => res.url().includes(`/api/public/sites/${site.subdomain}/cart/checkout`) && res.request().method() === "POST",
    );
    await cart.getByRole("button", { name: "Place cart order" }).click();
    const apiResponse = await response;
    expect(apiResponse.status()).toBe(200);
    const body = await apiResponse.json();
    expect(typeof body.orderNumber).toBe("string");
    expect(body.orderNumber.length).toBeGreaterThan(0);
    expect(body.paid).toBe(false); // never silently marked paid

    // 6. Real confirmation shown to the buyer in the UI (not just a 200).
    await expect(cart.getByRole("status").filter({ hasText: body.orderNumber })).toBeVisible();

    // 7. The cart was really cleared after checkout (not just visually) —
    // read the real localStorage cart the app itself reads/writes
    // (lib/create/shop-cart-storage.ts), after a fresh load so nothing is
    // left over from in-memory component state.
    await page.reload();
    const storedCart = await page.evaluate(
      (sub) => localStorage.getItem(`kebu_shop_cart_v1_${sub}`),
      site.subdomain,
    );
    expect(storedCart === null || JSON.parse(storedCart).length === 0).toBe(true);
    // With an empty cart and no pending checkout, the floating cart button
    // itself is not rendered at all (PublicShopCart returns null) — which is
    // further, independent confirmation that nothing is left in the cart.
    await expect(page.locator(".kebu-shop-cart-fab")).toHaveCount(0);
  });
}
