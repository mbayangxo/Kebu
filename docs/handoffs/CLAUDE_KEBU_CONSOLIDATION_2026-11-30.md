# KEBU consolidation handoff — 2026-11-30

For Claude and Codex: continue on the existing completion branch, not main. Preserve existing functionality; do not blindly merge historical deletions.

## Verified reconciliation
Builder P0 branch: 112 ahead, 367 behind; common ancestor 8c294c275d7c1d1d922cd1b7e73f949fd6c05c23. 262 changed paths: 101 removed, 99 modified, 62 added. First 60 removed paths below were individually fetched successfully on completion branch in prior audit turns. Remaining 41 not yet checked. Presence is not runtime verification. Deletion authors and reasons not yet established. No blanket merge performed.

## Existing work
PR #27 portrait repair merged at c9a2f886909cddf78fa7bd0562c782b00828a16f. PR #28 hero height repair opened; recheck CI and mergeability before merge. Creative recovery components committed at fa26ca61095c41e953a0770845bd47ba502583c3, bd615ddd089c5d2f0ba9354cae6a30ea9f686404, fd58ba446bf9c4b151031749e3aa279af27f30bc; not integrated, check existing native equivalents before wiring. QA project skqnxyaeimvbyrmdfzvk has native KCD operations and RLS enabled on inspected tables; functional acceptance outstanding. Use QA only. Preserve stronger current support authorization. November 29 consolidation and E2E branches previously 23 and 29 ahead respectively; reconcile overlap, preserve audit evidence and coordinate Mail ownership.

## File inventory
| Status | Path | Deletion presence check |
|---|---|---|
| modified | `app/account/page.tsx` | Not applicable |
| removed | `app/admin/login/page.tsx` | Present on completion branch |
| removed | `app/admin/page.tsx` | Present on completion branch |
| removed | `app/admin/record/page.tsx` | Present on completion branch |
| removed | `app/afcfta/page.tsx` | Present on completion branch |
| removed | `app/agents/amara/page.tsx` | Present on completion branch |
| removed | `app/agents/kwame/page.tsx` | Present on completion branch |
| removed | `app/agents/page.tsx` | Present on completion branch |
| removed | `app/agents/zuri/page.tsx` | Present on completion branch |
| removed | `app/api/agents/growth/route.ts` | Present on completion branch |
| removed | `app/api/agents/qa/route.ts` | Present on completion branch |
| removed | `app/api/agents/research/route.ts` | Present on completion branch |
| modified | `app/api/ai/route.ts` | Not applicable |
| modified | `app/api/apply-kit/route.ts` | Not applicable |
| modified | `app/api/build-business/route.ts` | Not applicable |
| modified | `app/api/build/route.ts` | Not applicable |
| modified | `app/api/country-intelligence/route.ts` | Not applicable |
| modified | `app/api/create/designs/[id]/export-to-product/route.ts` | Not applicable |
| modified | `app/api/discover/route.ts` | Not applicable |
| modified | `app/api/email/route.ts` | Not applicable |
| modified | `app/api/explain/route.ts` | Not applicable |
| added | `app/api/mail/mailboxes/check/route.ts` | Not applicable |
| modified | `app/api/mail/mailboxes/route.ts` | Not applicable |
| removed | `app/api/market/[id]/enquire/route.ts` | Present on completion branch |
| removed | `app/api/market/[id]/route.ts` | Present on completion branch |
| removed | `app/api/market/route.ts` | Present on completion branch |
| removed | `app/api/match/route.ts` | Present on completion branch |
| modified | `app/api/mcp/route.ts` | Not applicable |
| modified | `app/api/messages/unread-count/route.ts` | Not applicable |
| removed | `app/api/opportunity/countries/seed/route.ts` | Present on completion branch |
| removed | `app/api/opportunity/listings/seed/route.ts` | Present on completion branch |
| modified | `app/api/path/route.ts` | Not applicable |
| added | `app/api/projects/[id]/connections/route.ts` | Not applicable |
| modified | `app/api/projects/[id]/orders/route.ts` | Not applicable |
| modified | `app/api/projects/[id]/pages/route.ts` | Not applicable |
| added | `app/api/projects/[id]/shop/activate/route.ts` | Not applicable |
| modified | `app/api/projects/[id]/site-chrome/route.ts` | Not applicable |
| modified | `app/api/public/sites/[subdomain]/cart/checkout/route.ts` | Not applicable |
| modified | `app/api/scan/route.ts` | Not applicable |
| modified | `app/api/social/route.ts` | Not applicable |
| modified | `app/api/templates/route.ts` | Not applicable |
| removed | `app/assistant/page.tsx` | Present on completion branch |
| removed | `app/bankability/page.tsx` | Present on completion branch |
| removed | `app/blueprint/page.tsx` | Present on completion branch |
| removed | `app/brand/page.tsx` | Present on completion branch |
| modified | `app/browser/page.tsx` | Not applicable |
| removed | `app/budget-intel/page.tsx` | Present on completion branch |
| removed | `app/build-business/page.tsx` | Present on completion branch |
| removed | `app/build/page.tsx` | Present on completion branch |
| modified | `app/business/[id]/page.tsx` | Not applicable |
| modified | `app/business/page.tsx` | Not applicable |
| modified | `app/calendar/page.tsx` | Not applicable |
| removed | `app/capital-stack/page.tsx` | Present on completion branch |
| removed | `app/capital/page.tsx` | Present on completion branch |
| modified | `app/chat/page.tsx` | Not applicable |
| removed | `app/collective/page.tsx` | Present on completion branch |
| removed | `app/compare/page.tsx` | Present on completion branch |
| modified | `app/components/app-chrome.tsx` | Not applicable |
| modified | `app/components/app-shell.tsx` | Not applicable |
| modified | `app/components/create/builder-apps-panel.tsx` | Not applicable |
| modified | `app/components/create/builder-color-panel.tsx` | Not applicable |
| added | `app/components/create/builder-connections-panel.tsx` | Not applicable |
| modified | `app/components/create/builder-pages-panel.tsx` | Not applicable |
| added | `app/components/create/builder-section-inspector.tsx` | Not applicable |
| modified | `app/components/create/builder-shop-panel.tsx` | Not applicable |
| modified | `app/components/create/builder-site-chrome-panel.tsx` | Not applicable |
| modified | `app/components/create/builder-studio-chrome.tsx` | Not applicable |
| modified | `app/components/create/kdirection-layout.tsx` | Not applicable |
| modified | `app/components/create/maylecor-social-bar.tsx` | Not applicable |
| added | `app/components/create/site-renderer-nav.tsx` | Not applicable |
| added | `app/components/create/site-renderer-quiz.tsx` | Not applicable |
| modified | `app/components/create/site-renderer.tsx` | Not applicable |
| removed | `app/components/education-system.tsx` | Present on completion branch |
| removed | `app/components/kebu-app-sidebar.tsx` | Present on completion branch |
| modified | `app/components/kebu-landing-hero-cta.tsx` | Not applicable |
| modified | `app/components/kebu-mark.tsx` | Not applicable |
| modified | `app/components/kebu-nav-shell.tsx` | Not applicable |
| modified | `app/components/kebu-offline-banner.tsx` | Not applicable |
| modified | `app/components/kebu/kebu-world-switcher.tsx` | Not applicable |
| modified | `app/components/landing/kebu-opportunity-home.tsx` | Not applicable |
| added | `app/components/landing/kebu-studio-landing.tsx` | Not applicable |
| removed | `app/components/nav.tsx` | Present on completion branch |
| removed | `app/components/opportunity-score.tsx` | Present on completion branch |
| modified | `app/components/studio/studio-canvas-editor.tsx` | Not applicable |
| removed | `app/components/success-intel-card.tsx` | Present on completion branch |
| modified | `app/components/work/work-items-surface.tsx` | Not applicable |
| modified | `app/create/[id]/page.tsx` | Not applicable |
| modified | `app/create/[id]/preview/page.tsx` | Not applicable |
| modified | `app/create/[id]/use-project-autosave.ts` | Not applicable |
| modified | `app/create/page.tsx` | Not applicable |
| modified | `app/dashboard/page.tsx` | Not applicable |
| modified | `app/docs/page.tsx` | Not applicable |
| modified | `app/email/page.tsx` | Not applicable |
| removed | `app/feed/page.tsx` | Present on completion branch |
| modified | `app/for-organizations/page.tsx` | Not applicable |
| removed | `app/gatekeepers/page.tsx` | Present on completion branch |
| modified | `app/globals.css` | Not applicable |
| removed | `app/goals/page.tsx` | Present on completion branch |
| removed | `app/grants/[category]/page.tsx` | Present on completion branch |
| removed | `app/industry/[slug]/page.tsx` | Present on completion branch |
| removed | `app/industry/page.tsx` | Present on completion branch |
| modified | `app/layout.tsx` | Not applicable |
| modified | `app/library/page.tsx` | Not applicable |
| modified | `app/map/[country]/page.tsx` | Not applicable |
| modified | `app/map/page.tsx` | Not applicable |
| removed | `app/market/[id]/page.tsx` | Present on completion branch |
| removed | `app/market/guide/page.tsx` | Present on completion branch |
| removed | `app/market/manage/[id]/page.tsx` | Present on completion branch |
| removed | `app/market/new/page.tsx` | Present on completion branch |
| removed | `app/market/page.tsx` | Present on completion branch |
| removed | `app/matches/page.tsx` | Present on completion branch |
| modified | `app/messages/page.tsx` | Not applicable |
| added | `app/my-sites/[id]/email/page.tsx` | Not applicable |
| modified | `app/my-sites/page.tsx` | Not applicable |
| removed | `app/network/join/page.tsx` | Present on completion branch |
| removed | `app/network/page.tsx` | Present on completion branch |
| removed | `app/newsroom/page.tsx` | Present on completion branch |
| modified | `app/not-found.tsx` | Not applicable |
| removed | `app/opportunities/[country]/page.tsx` | Present on completion branch |
| removed | `app/opportunities/page.tsx` | Present on completion branch |
| removed | `app/opportunity/[id]/page.tsx` | Present on completion branch |
| removed | `app/opportunity/cards/[slug]/page.tsx` | Present on completion branch |
| removed | `app/opportunity/cards/page.tsx` | Present on completion branch |
| removed | `app/opportunity/countries/[code]/page.tsx` | Present on completion branch |
| removed | `app/opportunity/countries/page.tsx` | Present on completion branch |
| removed | `app/opportunity/intake/page.tsx` | Present on completion branch |
| removed | `app/opportunity/listings/page.tsx` | Present on completion branch |
| modified | `app/opportunity/page.tsx` | Not applicable |
| removed | `app/opportunity/research/page.tsx` | Present on completion branch |
| modified | `app/page.tsx` | Not applicable |
| removed | `app/path/page.tsx` | Present on completion branch |
| removed | `app/procurement/page.tsx` | Present on completion branch |
| removed | `app/programs/page.tsx` | Pending |
| modified | `app/reach/board/page.tsx` | Not applicable |
| modified | `app/reach/page.tsx` | Not applicable |
| removed | `app/register/senegal/page.tsx` | Pending |
| removed | `app/regulatory/page.tsx` | Pending |
| removed | `app/remittance/page.tsx` | Pending |
| modified | `app/rooms/[id]/page.tsx` | Not applicable |
| modified | `app/rooms/page.tsx` | Not applicable |
| removed | `app/scan/page.tsx` | Pending |
| modified | `app/search/page.tsx` | Not applicable |
| removed | `app/social/page.tsx` | Pending |
| removed | `app/sovereignty/page.tsx` | Pending |
| modified | `app/spaces/page.tsx` | Not applicable |
| removed | `app/starts/page.tsx` | Pending |
| modified | `app/studio/[id]/page.tsx` | Not applicable |
| modified | `app/studio/brand/page.tsx` | Not applicable |
| modified | `app/studio/new/page.tsx` | Not applicable |
| modified | `app/studio/page.tsx` | Not applicable |
| modified | `app/studio/video/new/page.tsx` | Not applicable |
| removed | `app/success/page.tsx` | Pending |
| removed | `app/succession/page.tsx` | Pending |
| modified | `app/tools/page.tsx` | Not applicable |
| modified | `app/work/page.tsx` | Not applicable |
| added | `docs/BUILDER_P0_INCREMENT_PLAN.md` | Not applicable |
| added | `docs/BUILDER_SHOP_RELIABILITY_PROGRAM.md` | Not applicable |
| added | `docs/CAPABILITY_AUDIT_LEDGER.md` | Not applicable |
| added | `docs/KEBU_PRODUCT_DEPTH_QUALITY.md` | Not applicable |
| modified | `lib/create/device-overrides.ts` | Not applicable |
| modified | `lib/create/offline-queue.ts` | Not applicable |
| modified | `lib/create/site-aesthetics.ts` | Not applicable |
| modified | `lib/create/site-chrome.ts` | Not applicable |
| modified | `lib/create/website-schema.ts` | Not applicable |
| removed | `lib/data/africa-sectors.ts` | Pending |
| removed | `lib/data/all-country-programs.ts` | Pending |
| removed | `lib/data/blueprint.ts` | Pending |
| removed | `lib/data/brand-deep-dives.ts` | Pending |
| removed | `lib/data/brand-intelligence.ts` | Pending |
| removed | `lib/data/branding-playbook.ts` | Pending |
| removed | `lib/data/build-opportunities.ts` | Pending |
| removed | `lib/data/capital-intelligence.ts` | Pending |
| removed | `lib/data/country-deep-profiles.ts` | Pending |
| removed | `lib/data/country-gaps.ts` | Pending |
| removed | `lib/data/country-intelligence.ts` | Pending |
| removed | `lib/data/country-profiles.ts` | Pending |
| removed | `lib/data/country-wealth.ts` | Pending |
| removed | `lib/data/economic-sovereignty.ts` | Pending |
| removed | `lib/data/education-moments.ts` | Pending |
| removed | `lib/data/feed-items.ts` | Pending |
| removed | `lib/data/global-exploitation.ts` | Pending |
| removed | `lib/data/hidden-opportunities.ts` | Pending |
| removed | `lib/data/import-export-gaps.ts` | Pending |
| removed | `lib/data/industry-intelligence.ts` | Pending |
| removed | `lib/data/local-starts.ts` | Pending |
| removed | `lib/data/migration-data.ts` | Pending |
| removed | `lib/data/network-profiles.ts` | Pending |
| removed | `lib/data/procurement-examples.ts` | Pending |
| removed | `lib/data/program-intel.ts` | Pending |
| removed | `lib/data/registration-guides.ts` | Pending |
| removed | `lib/data/sample-opportunities.ts` | Pending |
| removed | `lib/data/sector-intelligence.ts` | Pending |
| removed | `lib/data/success-stories.ts` | Pending |
| removed | `lib/market-data.ts` | Pending |
| modified | `lib/navigation/marketing-nav.ts` | Not applicable |
| removed | `lib/opportunity/curated-listings.ts` | Pending |
| modified | `lib/shop/cart-order.ts` | Not applicable |
| modified | `lib/shop/payment-ledger.ts` | Not applicable |
| modified | `lib/shop/stock.ts` | Not applicable |
| modified | `lib/studio/canvas-document.ts` | Not applicable |
| modified | `lib/studio/create-presets.ts` | Not applicable |
| added | `public/brand/kebu-brand-dna.jpg` | Not applicable |
| added | `public/brand/kebu-logo-full.png` | Not applicable |
| added | `public/brand/kebu-mark.svg` | Not applicable |
| added | `quality/capability-audit.yaml` | Not applicable |
| added | `supabase/migrations/20260921005500_site_connections.sql` | Not applicable |
| added | `supabase/migrations/20260922011514_fix_studio_design_rls_recursion.sql` | Not applicable |
| added | `supabase/migrations/20260922012040_fix_studio_design_owner_returning_rls.sql` | Not applicable |
| added | `supabase/migrations/20260922120000_kebu_mail_m4_multi_mailbox.sql` | Not applicable |
| added | `supabase/migrations/20260923010000_expand_studio_design_types.sql` | Not applicable |
| added | `supabase/migrations/20260923023000_checkout_reservations.sql` | Not applicable |
| added | `supabase/migrations/20260923030000_payment_ledger_idempotency.sql` | Not applicable |
| added | `supabase/missing-rls-notes.sql` | Not applicable |
| modified | `tests/account/kebu-onboarding-home-handoff.test.ts` | Not applicable |
| modified | `tests/account/kebu-space-mental-model.test.ts` | Not applicable |
| modified | `tests/create/builder-assets-apps-recovery-ux.test.ts` | Not applicable |
| added | `tests/create/builder-contextual-shell-contract.test.ts` | Not applicable |
| added | `tests/create/builder-motion-contract.test.ts` | Not applicable |
| added | `tests/create/builder-offline-crash-recovery.test.ts` | Not applicable |
| added | `tests/create/builder-offline-queue.test.ts` | Not applicable |
| added | `tests/create/builder-preview-chrome-parity.test.ts` | Not applicable |
| added | `tests/create/builder-reorder-recovery.test.ts` | Not applicable |
| added | `tests/create/builder-responsive-inspector-ux.test.ts` | Not applicable |
| added | `tests/create/builder-responsive-navigation-renderer.test.ts` | Not applicable |
| added | `tests/create/builder-responsive-navigation.test.ts` | Not applicable |
| added | `tests/create/builder-responsive-section-editing.test.ts` | Not applicable |
| added | `tests/create/builder-section-mutation-contract.test.ts` | Not applicable |
| added | `tests/create/builder-shop-activation.test.ts` | Not applicable |
| added | `tests/create/builder-structural-history-boundary.test.ts` | Not applicable |
| added | `tests/create/builder-typography-media-contract.test.ts` | Not applicable |
| added | `tests/create/builder-undo-persistence.test.ts` | Not applicable |
| added | `tests/create/builder-yande-placement.test.ts` | Not applicable |
| modified | `tests/create/maylecor-social-empty.test.ts` | Not applicable |
| added | `tests/create/offline-banner-truthfulness.test.ts` | Not applicable |
| added | `tests/create/site-chrome-remove.test.ts` | Not applicable |
| modified | `tests/create/theme-typography.test.ts` | Not applicable |
| modified | `tests/opportunity/listings.test.ts` | Not applicable |
| added | `tests/platform/chat-api.test.ts` | Not applicable |
| modified | `tests/platform/kebu-entry-journey-consistency-closure.test.ts` | Not applicable |
| modified | `tests/platform/kebu-entry-journey-refinement.test.ts` | Not applicable |
| modified | `tests/platform/kebu-public-onboarding-trust.test.ts` | Not applicable |
| added | `tests/platform/work-items-api.test.ts` | Not applicable |
| added | `tests/rooms/rooms-api.test.ts` | Not applicable |
| added | `tests/shop/cancel-inventory-semantics.test.ts` | Not applicable |
| added | `tests/shop/cart-reservation-flow.test.ts` | Not applicable |
| added | `tests/shop/checkout-commit-idempotency.test.ts` | Not applicable |
| added | `tests/shop/checkout-incentive-ids.test.ts` | Not applicable |
| added | `tests/shop/checkout-reservation-migration.test.ts` | Not applicable |
| added | `tests/shop/deferred-incentives.test.ts` | Not applicable |
| added | `tests/shop/gift-card-reservation.test.ts` | Not applicable |
| added | `tests/shop/multi-line-reservations.test.ts` | Not applicable |
| added | `tests/shop/payment-ledger-idempotency.test.ts` | Not applicable |
| added | `tests/shop/provider-start-reservation-cleanup.test.ts` | Not applicable |
| added | `tests/shop/refund-idempotency.test.ts` | Not applicable |
| added | `tests/studio/destination-presets-export-contract.test.ts` | Not applicable |
| added | `tests/studio/export-to-shop-boundary.test.ts` | Not applicable |
| added | `tests/studio/layer-visibility.test.ts` | Not applicable |
| added | `tests/studio/offline-reload-recovery.test.ts` | Not applicable |
| modified | `tests/studio/product-ui.test.ts` | Not applicable |
| added | `tests/studio/save-ordering.test.ts` | Not applicable |
| modified | `tests/studio/ux-final-sweep.test.ts` | Not applicable |
| modified | `tests/studio/ux-timeline-chrome-refinement.test.ts` | Not applicable |

## Next actions
Account for all 112 commits, identify deletion authors and reasons, check remaining 41 paths, compare missing implementations and tests against current equivalents, integrate genuine missing work with CI and QA verification. Do not promote main or perform destructive migrations. This handoff is documentation, not a claim of completed implementation.
