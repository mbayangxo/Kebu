import { mergeSiteCommerce } from "@/lib/create/site-commerce";

export const CHECKOUT_EMAIL_REQUIRED_MESSAGE = "Add your email so we can send your receipt.";

/**
 * Checkout email rule (owner decision, Dec 2026):
 * - every order needs an email — it is where the receipt goes;
 * - the 6-digit code is only asked for when the shop owner switched on
 *   "Verify buyer email with a code" (commerce.verifyCheckoutEmail).
 * Reads the published snapshot's commerce, so the rule follows what is live.
 */
export function checkoutEmailRequiresCode(snapshot: unknown): boolean {
  const seo = snapshot && typeof snapshot === "object" ? (snapshot as { seo?: { commerce?: unknown } }).seo : undefined;
  return mergeSiteCommerce(seo?.commerce).verifyCheckoutEmail === true;
}
