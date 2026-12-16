import { jokoCheckoutAvailable } from "@/lib/create/site-commerce";
import type { WebsiteDefinition } from "@/lib/create/website-schema";

/**
 * Server-only gates for payment rails that need server credentials.
 *
 * The public shop decides which payment buttons to show in the browser, which
 * cannot see server environment variables. Without these gates a shop with
 * "Prefer JOKO checkout" switched on offered JOKO even when this server had no
 * JOKO connection: the buyer picked it, an unpaid order was saved, and they had
 * no way to pay it (seen on production, order ORD-C11F-00002).
 */

export const JOKO_UNAVAILABLE_MESSAGE =
  "JOKO payments aren't available for this shop yet. Choose another way to pay.";

/** True when an order asks for JOKO but this server cannot start a JOKO checkout. */
export function jokoRequestedButUnavailable(paymentPreference: string | null | undefined): boolean {
  return paymentPreference === "joko" && !jokoCheckoutAvailable();
}

/**
 * Returns the definition a visitor should receive: identical, except JOKO is not
 * offered at checkout while this server has no JOKO connection. The owner's saved
 * setting is untouched, so JOKO reappears as soon as the server is connected.
 */
export function withLivePaymentRails(definition: WebsiteDefinition): WebsiteDefinition {
  if (jokoCheckoutAvailable()) return definition;
  const seo = definition.seo as (WebsiteDefinition["seo"] & { commerce?: { preferJokoCheckout?: boolean } }) | undefined;
  if (!seo?.commerce?.preferJokoCheckout) return definition;
  return {
    ...definition,
    seo: { ...seo, commerce: { ...seo.commerce, preferJokoCheckout: false } },
  } as WebsiteDefinition;
}
