# Checkout certification follow-up — 2026-11-30

Kebu integration candidate: 4e40a9e2963f831bd7bcdd1385be2a241f46317f. The Vercel lookup returned no deployment for this exact SHA. The earlier staging result is not transferable. Certification: **open**.

A targeted run with the PGlite module and Chromium configured executed 408 tests across payments, shop, Code and site visibility: 370 passed, one timed out, 37 skipped. The site visibility file then passed all three checks in isolation with a 20-second deadline. Two Code phone browser fixtures passed; the storefront fixture emitted a missing-auth diagnostic and is not hosted acceptance. Real SQL coverage included Wave settlement, checkout atomicity, digital fulfillment and JOKO permissions. No skips were removed to create a passing count.

Remaining 37 focused checks: Wave native settlement (2); cart recovery browser (6) and independent-session concurrency (5); customer accounts (7); full customer journey (1); cancellation concurrency (5); seller balances/payouts (11). They require disposable native PostgreSQL. Do not point local/admin fixture suites at shared QA or production.

YANMAY separately has the READY preview for e46de33369cbd9ec4a2c8e74d4d2d13c860406aa. Its three local Stripe tests passed. Issue #24 records an earlier kiosk quote of $10.88. That is neither a fresh browser pass on this SHA nor a Stripe receipt or independent tax reconciliation. The test-mode Stripe configuration, QA tenant and DB binding, applied schema, and enrolled kiosk must be verified before submitting payment. No payment or refund was initiated.

Closure requires: repeat the native suites without skips; record the broader suite results and inapplicable fixtures separately; establish an exact-SHA QA deployment and attest its environment; use a safe priced QA menu and an independent expected subtotal/tax/total; verify checkout displays them and the test provider and Kebu ledger agree; confirm one paid kitchen order and a provider-confirmed refund. Preserve redacted receipts. Do not use real money or production customer data.
