import { notFound } from "next/navigation";
import { CheckoutFixture } from "./checkout-fixture";

/**
 * Dev-only fixture for checkout UI: physical, digital, mixed cart, pickup,
 * POS and the merchant receipt. No DB or auth — the e2e spec stubs the API
 * routes; server rules are covered by unit and PGlite tests.
 */
export default function CheckoutFixturePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <CheckoutFixture />;
}
