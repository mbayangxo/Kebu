# Kebu Code

Kebu Code is a signed-in general work workspace, separate from Kebu Builder's visual editor. Its purpose is to turn a request and relevant context into work an owner can review, revise, keep and export. Documents and browser projects are the first artifact types. Store commerce is an optional capability for ordinary Kebu owners and never a requirement for using the workspace. Both surfaces use the existing Yande model gateway.

## Documents

Open **Documents** from `/code`. Create a private document for a proposal, brief, handover, or another writing task. Write directly or ask Yande to draft from the saved text, a brief, and up to two UTF-8 text, Markdown, or CSV references. Reference files are request context only, sent to the model provider when drafting and not retained with the saved document. Model drafts are proposals; review missing facts, move the text into the editor, edit it, and save explicitly. Save and restore use revision checks. You can reopen stale documents after copying or exporting your draft. Deleting removes the document and its saved revision history from the application.

Word and Markdown downloads export the current editor text. Word renders headings and basic list markers and leaves other Markdown as text; it does not embed active links, scripts, or uploaded files. No model is needed for manual edits, saves, or exports. This slice does not add arbitrary file execution, a general attachment store, or hosted store checkout for generated apps.

Local verification covers signed-in route behavior with controlled provider responses, the actual migration and account isolation on local SQL, and a mobile Chromium interaction test with a fixture API. Hosted migration, signed-in hosted acceptance and real Yande requests are pending. No specific merchant app is commissioned as part of Kebu Code.

## First implemented slice

Open `/code` from a Kebu account. Create a private project, edit HTML/CSS/JavaScript, save a revision, compare a model proposal against saved source, accept it explicitly, and export the three files as a ZIP. There is a static, sandboxed HTML/CSS layout preview. Source is not executed on Kebu servers or in the workspace preview. The last eight prior revisions are retained; restoring creates a new revision. Saves cannot silently overwrite newer UI edits from another tab.

The server only accepts a proposal for the signed-in owner's existing project, and generation cannot save changes. A store subdomain supplies only a verified public storefront link as context. It does not grant access to the store, a service credential, private catalog data, or customer records. Generated source, store context, and prompt go to the configured AI provider when the owner requests a proposal. Keep secrets and customer data out of source and prompts.

## Store connection and design direction

Select a Store project that you own, attach it to the workspace, and read the current active products, price labels and tracked product stock. Variant counts remain in Shop. The connection is saved, can be removed, and does not grant generated apps or their customers access to the owner's catalog. Store ownership and project type are verified again on every read; database policy also checks attachments. If a store changes owners, disconnect it before saving further source changes.

An owner can select **Get storefront link** to verify that the attached Store is still theirs, is public and published, has Shop open, and displays an active linked product. Kebu constructs its own products-page URL rather than using an arbitrary deployment path. Paste the provided anchor inside `index.html`, or choose **Export with storefront page** to include a ready-to-open `shop.html` and instructions alongside the untouched app files. Export rechecks eligibility. The verified page also provides links to its active linked products: choose a product in the workspace, or use the product list in the exported shop page. An optional product-and-quantity link carries a suggestion of 1–20 units. The shopper confirms the quantity on Shop before the browser cart changes; subscriptions use their regular flow. Each link opens the existing product card and leaves item options, add-to-cart and payment to the shopper on Kebu Shop. An exported URL is public and static, so refresh it if the store moves or closes. This is a storefront handoff: Kebu Shop handles the customer interaction and any payment. No API key or direct checkout permission is granted by exporting.

A separate Design direction field guides the proposal. Describe the visual style, colors, layout, mobile behavior and what to keep. The app's behavior belongs in the main request. Source review is available before either kind of change is saved.

A Style reference (optional) upload lets you attach up to 4 screenshots/photos for visual direction when asking Yande for a proposal — reusing the same draft-photo upload and trusted-fetch mechanism Build It For Me's own style reference control uses (`lib/generation/reference-images.ts`), so the two creation surfaces behave the same way. The model is instructed to use it only for palette/spacing/typography mood, never to copy its literal text, data, or layout structure into your files; a reference that fails to fetch is reported back as a warning, never silently dropped, and generation still proceeds text-only. Click-to-edit selection remains a separate, not-yet-built future slice.

### Cart order integrity checkpoint

The storefront cart now calls one service-only database transaction for the order header, order lines, tracked product stock, discount use, gift-card debit, and any JOKKO fulfillment record. Insufficient stock or a failed item insert rolls back the order and all these effects. An exact replay of a checkout attempt returns the recorded order without repeating effects; a retry that changes the details is rejected. The checkout UI saves only a random recovery ID in browser storage before submitting. An interrupted checkout blocks a new submission until recovery either finds its saved receipt or atomically closes the unsaved attempt, fencing delayed requests. A replay does not restart a payment attempt or imply payment succeeded.

The next source milestone adds tracked variant reservations and exact, idempotent cancellation. Both aggregate product stock and tracked variant stock are deducted in the order transaction; cancellation restores only those captured reservations, regardless of later tracking-setting changes. Existing receipts without snapshots retain the prior cancellation path. Whole-cart header quantities now allow up to 480 units (24 lines × 20), and duplicate lines exceeding the per-product/variant limit are rejected rather than silently reduced.

Local acceptance covers 37 focused checks: six real Chromium UI/recovery-route/native-database cases, five independent PostgreSQL-session races with observed lock barriers, SQL rollback/permissions/upgrade checks, service tests and input/storage validation. The browser harness uses the real cart and recovery route with a minimal database adapter; it is not a hosted full-application or payment-provider test. See [the milestone audit](../audits/KEBU_CODE_CART_RECOVERY_2026-11-20.md).

Recovery reveals only a minimal receipt to the holder of the random attempt ID. No customer data, payment URL, payment restart or payment-success claim is returned. Saved recovery receipts require explicit cart clearing; an outage or offline state retains the pending marker. Do not clear browser storage to bypass uncertain checkout. Normal cancellation is stock bookkeeping, not an external refund or gift-credit reversal.

Hosted migrations, ordinary signed-in full-app/provider acceptance, payment-link recovery and refund/credit reversal remain release gates. No generated app has checkout or rewards authority yet.

## Next build for real store apps

1. Add an owner-approved app-to-store attachment with separate development and production scopes, stable Store SDK contracts, public catalog and server-owned stock/price checks. Use Kebu sign-in for the workspace and separately add app-user sign-in and guest checkout.
2. Add reusable orders, kitchen/pickup status, membership roles, order recovery, and provider-verified checkout/refunds. Use durable idempotency so retries cannot duplicate orders, stock deductions, or credits.
3. Add separate audited ledgers for customer loyalty, gift card credit, and creator earnings, including refund offsets and payout states. A creator's rate is captured at sale time. These are reusable commerce features, not part of the generated source's authority.
4. Add isolated interactive execution/preview, browser and integration checks, and an explicit release gate. No general shell, live credentials or backend code execution is enabled in this slice.

Use a generic store fixture to verify the flow before giving owners a production checkout connection. A signed-in shop owner should be able to create a mobile ordering app, preview a test order through pickup, inspect exactly one points award and creator earning after a retry, and see both reverse correctly on a test refund.

## Verification and rollout

The checked-in SQL migration provisions workspace storage and owner-only RLS. It has only been applied in an isolated test database. Hosted readiness requires applying the reviewed migration to QA, opening the app as an ordinary test account, and checking a configured Yande provider, save/restore, and ZIP download. No live production write or deployment is part of this checkpoint.

### Approved hosted checkout

A store owner can approve or revoke a seven-day link for the current app revision. Use a distinct server-only `KEBU_CODE_CHECKOUT_SIGNING_KEY` (at least 32 random bytes). Saving, changing the store, or revoking links increments the revision and closes existing approvals to new review requests. A shopper who already added items can still use the ordinary public store cart. The signed link lets a generated app send product IDs, optional variant IDs and quantities to Kebu's review page. It cannot place an order, provide a price, request a refund or move money. Kebu checks ownership, publication, catalog and stock before review and the existing Shop checkout checks the order again at submission.

The QA checkout foundation was applied on November 22, 2026 (ledger version `20261122094113`). See [the QA migration receipt](../audits/KEBU_CHECKOUT_QA_2026-11-22.md). Hosted browser and provider acceptance still require a protected preview tied only to QA, a checkout signing key, and a sandbox payment account. Use two authenticated accounts to check owner approval and revocation, then verify a mobile purchase, callback replay, and provider refund against the order and ledger.
