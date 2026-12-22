# ALKEBULAN completion registry

19 December 2026 · Development baseline b04054a · Codex scope in this checkpoint covers business portfolio, ASKAAN opening offers and factory quality holds.

ALKEBULAN is the shared industrial, commercial and economic development infrastructure. KEBU is its technology identity. Independent ownership, contractual authority, employee permissions, application grants and consolidated reporting are separate decisions. Operation Afrik Jam Kanam, Opportunity One Million and Opportunity Linguère depend on these boundaries.

## Evidence rules

GREEN means verified only for the named behavior and test level. YELLOW includes partial coverage and unresolved branch differences. RED identifies a missing implementation in the reviewed path. BLOCKED requires external access, authorization or infrastructure. No hosted acceptance is implied.

This initial inventory covers 238 page files, 403 API route files and 217 migration directory entries before this change on the development snapshot. Counts measure discovery only. The audit sampled critical paths and does not certify every route. The local checkout was reconciled through GitHub comparison from f7d7e5e to b04054a (16 commits ahead, none behind, 66 file changes). The normal workspace check could not reach its remote. Check main, release branches and independent repositories before treating a missing name as a missing service.

| Area | Status | Evidence and remaining acceptance |
|---|---|---|
| Master site, universal account, independent domains | YELLOW | app/page.tsx, app/auth, app/api/account and app/api/kebu-domains exist. Verify brand, cross-domain sessions, revocation and independent launch for each app. |
| App marketplace, developer publishing, authorized integrations | YELLOW | app/api/app-store and developer_app_marketplace migration support personal installs. Business-scoped grants, revocation and developer isolation need verification. |
| Company registration, teams, permissions | YELLOW | app/api/businesses uses active memberships and registration idempotency. Verify invitations, offboarding and owner recovery across services. |
| Localization, currencies, responsive and installable apps | YELLOW | Manifest present. Quote form uses XOF. Verify country, language, offline behavior and mobile on each service. |
| JENDA and JAAY | YELLOW | Existing shop, POS, retail and business tools. Verify multi-seller inventory, order splits, independent storefronts, merchant reporting and returns. |
| ASKAAN | YELLOW | B2B directory, negotiated offers and production requirements. Supplier capability matching, contractual MOQ, price tiers, physical sample fulfillment and factory work order transfer remain. |
| ASKOO and FEEÑ | YELLOW | Feed, reach and campaign paths require creator attribution, advertising permissions and earnings reconciliation checks. |
| JELI | YELLOW | Shipping, local delivery and order lot assignment exist. Verify warehousing, scanning, sorting, pickups and custody handoffs. |
| WECCI and BOKK | YELLOW | Audit market workflows for atomic bids, timed close, rental availability, reservation conflicts and returns. Separate services unverified. |
| LIGUEEY | YELLOW | Existing liguey routes and tests. Verify applicant access, employer review, hiring and workplace handoff. |
| MBOLO and HALAT | YELLOW | Network, chat and halat paths exist. Check group moderation, discussion permissions and independent app access. |
| Procurement, suppliers, formulation, planning and work orders | YELLOW | Existing procurement, Recipe Lab, product gate, inventory lots and batches. Verify supplier receipt reconciliation, component planning, substitutions, production capacity and non-food units. |
| Equipment, preventive maintenance and downtime | RED | No equipment assignment or maintenance scheduling in the inspected batch workflow. |
| Quality, output, recalls and distribution | YELLOW | Optional holds, ingredient consumption, output lots and order trace. Laboratory results, mandatory release policies, downstream quarantine and recall execution remain. |
| Costing, workforce and factory financials | YELLOW | Packaging cost and workplace data exist. Reconcile material, labor, overhead, currency and ledger totals. |
| Packaging and co-packing | YELLOW | Quote terms support physical sample, artwork and minimum requests. Accepted offers now support reference reviews and buyer release. Studio uploads, binding requirements, packaging inventory and JELI handoff remain. |
| Multi-brand operations | YELLOW | Active membership overview and limited production summary. Verify independent ledgers, budgets, catalogs, kits, shared purchasing and parent delegation. |
| Holding company financial rollup | RED | No ownership-based consolidation or intercompany elimination in company_portfolio. Never infer ownership from membership. |
| Communications and UBUNTU | YELLOW | Mail, chat, support and workplace routes. Verify sandbox adapters, OTP, opt-outs, two-way messaging, usage, numbers, call routing, shifts, training, QA, contracts, SLAs, billing and client isolation. |
| Carrier delivery and voice | BLOCKED | Requires verified provider connection and authorization. No outbound tests. |
| XAAM-XAAM and IAWIC Foundry | YELLOW | Programs, grants and opportunities require independent application, assessment, mentor, prototype, funding, supplier and launch tracking. |
| Opportunity One Million and Linguère | YELLOW | Country, city and opportunity research exists. Validate municipal profiles, industrial needs, cooperatives, infrastructure projects and consent-controlled skills and employment records. |
| Verified municipal jobs retained | RED | No longitudinal verification in inspected opportunity discovery flow. Require consent, minimization, access and retention limits. Government ID remains outside this system. |
| Builder, Build It For Me, Studio, AI, video, photography, 3D | YELLOW | Separate create, studio and generation work. Reconcile open PRs 30–33 before edits. Verify traditional, immersive and hybrid authoring, physics, exports, playback, reduced motion and device parity. |
| Brand Kits, Asset Marketplace and Marketplace Ready | YELLOW | Verify shared read/write rights, licensing, media validation and publication gates with two unrelated businesses. |
| May Lècor, K-Direction, NDAOAN House, DKLNS, For The Mayjor Good | YELLOW | Each needs separate owner save, reopen, publish, device review and visual sign-off. Verify press approvals and direct download denial. No creative branch edited. |
| Kebu Code, Mail, Search, Work Hub, OS and YANDE | YELLOW | Verify independent access, provider portability, sandboxing, delivery, search scope, collaboration and OS milestones. PR 23 overlaps productivity tools. |
| STOP HATIAR | YELLOW | Confirm location of private intake backend. Require confidential routing, assigned reviewers, evidence access, safeguarding, escalation and publication review before accepting sensitive data. |
| TAKK | YELLOW | Verify isolated hosting, databases, backups, streaming, per-business metering, threshold warnings, independent monitoring and rollback. |
| Production verification | BLOCKED | Public Kebu root returned HTTP 402 DEPLOYMENT_DISABLED at 03:48 UTC on 20 December. No paid action, resume, live migration or deployment. |

## Verified increments

| Behavior | Status | Reproduction and boundaries |
|---|---|---|
| Production offer validation and persistence | GREEN local | tests/b2b/production-brief.test.ts and rfq-negotiation.local.test.ts. Existing createRfqSchema folds optional requirements into the opening terms. Local PGlite applied the actual RFQ migration. Buyer and seller read the brief, outsider did not. Normal offers remain compatible. |
| Batch hold and release | GREEN local | tests/inventory/manufacturing-rls.local-pg.test.ts. Active founder, administrator or store manager with manufacturing entitlement. Row lock and expected revision prevent stale decisions. Database constraint rejects completed status on hold. Unreviewed batches retain previous behavior. Release records actor, timestamp and reason. Same manager may release. |
| Company production counts | GREEN local | manufacturing_portfolio derives scope from auth.uid(). Running includes held. Companies without permission are omitted. Failed count retrieval is unavailable. No cost totals or reviewer notes are sent to the portfolio. |
| Responsive component interactions | GREEN isolated Chromium | Real React components with stub shell, navigation and API responses at 360, 768 and 1440 CSS pixels. Held and released a batch, submitted a co-packing request, searched and filtered 100 synthetic companies. Checked horizontal overflow. No live account, real device or end-to-end HTTP claim. |

## Integration and rollout

Use the existing environment with dependencies installed. Set KEBU_LOCAL_PGLITE_ROOT to the absolute local @electric-sql/pglite package directory and unset DATABASE_URL. Run the following from the project root.

```sh
node_modules/.bin/vitest run tests/inventory tests/b2b tests/business tests/marketplace tests/app-store tests/opportunity tests/entitlements tests/retail-ops tests/liguey --maxWorkers=2
```

Apply 20261220010000_batch_quality_reviews.sql only in an authorized test database after existing inventory and manufacturing migrations. Verify PostgREST discovery, held lot rollback, revoked membership, parallel review and completion, and browser authentication before rollout. The new factory GET depends on manufacturing_reviewed_batches. Deploy SQL first. If UI rollback is needed retain the database guard and review history. Avoid dropping the column. Monitor per-row history size and portfolio query latency. Check PRs 7–9 for security and foundation overlap. No CI, hosted preview, production, external Claude session or provider verification is claimed here.

Local run on 19 December returned 378 passed, 11 skipped, 0 failed in the selected suites. The 100-company SQL fixture removed suspended and inactive access and denied a viewer. Focused TypeScript checks passed. ESLint reported two React effect warnings and no errors. The skipped cases remain unverified.

## ASKAAN follow-up on f772c89

**GREEN at local SQL and component level** for accepted-offer sample and artwork reference decisions. See [review scope](decisions/askaan-production-reviews.md). The release record has no side effects in factory, inventory, logistics or payments. Overall co-packing remains YELLOW.

- The selected regression suites passed 379 checks and skipped 11 before the final history query adjustment. The subsequent B2B run passed 19 and skipped 5 including an isolated browser harness. Results overlap.
- The committed RFQ SQL test covers changes, resubmission, dual membership, stale revision, approval prerequisites, outsider denial, hidden actors and release lock. Four route tests exercise the real POST handler with mocked authentication and database responses. Focused TypeScript passed. Lint flagged the thread page load effect.
- The temporary Chromium harness loaded the real RFQ page with a substituted shell and routing, switching synthetic users through an HTTP adapter to the PGlite functions. Sample review, request for changes, release, reload and horizontal overflow passed at widths 360, 768 and 1440. No hosted session was used.
- Apply 20261220020000_askaan_production_reviews.sql after the RFQ migration in an authorized test database before deploying the UI. Check authenticated PostgREST, cache isolation, concurrent users, revoked memberships and long revision histories. No hosted migration or deployment has been run.

## ASKAAN factory connection after dda12cf

GREEN for local single-batch assignment and limited progress visibility. The SQL fixture negotiated 50 jars down to 40, denied the wrong quantity, prevented double assignment, replaced a cancelled run, blocked completion on hold, flagged a 36-jar yield and followed the lot through order assignment and recall. No order was placed outside the test. The buyer receives status only. Independent third parties cannot read the state.

29 focused checks passed across the RFQ SQL, production brief, API and manufacturing suites. A separate temporary Chromium harness assigned the replacement at 360px and verified buyer shortfall status without the private batch code at 360, 768 and 1440px. It connected the real page to the local database through a test adapter. Hosted API, real accounts and parallel database sessions remain unverified.

Apply 20261220030000_askaan_contract_batches.sql only after both batch quality and production review migrations in an authorized test environment. Check default privileges and generated RPC types. Verify supplier permissions again with real accounts before hosting. YELLOW for product identity validation, unit conversion, separately approved amendments, shortage resolution and JELI fulfillment. No billing, payment or production changes.

## ASKAAN multi-batch scheduling

A released offer can be split across supplier batches within the agreed quantity and unit. Cancellation frees scheduled capacity, and the buyer and supplier can see scheduled and produced totals. The original batch assignment remains in history. The split keeps the same supplier product across batches. Product matching against the buyer's approved specification remains a supplier confirmation. Short-yield remediation and JELI fulfillment remain open.

The local manufacturing SQL suite passed 10 tests. The migration is pending hosted application and real-account verification.
