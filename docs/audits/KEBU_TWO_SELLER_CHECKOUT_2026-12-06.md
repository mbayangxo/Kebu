Candidate: 0c64b6aed694ba3de39021798eb14e92f7017a91.

Existing verify-shop-purchase-local-ui.mjs harness: two Chromium journeys passed, zero skipped. Each storefront created its own pending order and line item in isolated PostgreSQL using WhatsApp payment preference. Simultaneous retries returned the same order number and created one order. Direct order access was denied to anonymous and ordinary authenticated roles in the fixture. No test-provider payment, tax reconciliation, refund, or seller UI isolation asserted. The shared marketplace catalog was not exercised.

Vercel listed no exact-commit deployment or separate custom environment. Preview Supabase target could not be attested and no Stripe or Paystack keys were listed for the project. No deployment or order was attempted there.

Next: confirm Preview-only QA binding and test provider, deploy the exact candidate privately, then reconcile checkout tax, payment, refund, and seller balance. For the marketplace, put shoppable products from two opted-in stores in a shared catalog, route to existing single-seller carts, and verify seller-scoped inventory and order visibility. Leave multi-seller carts for a later slice.
