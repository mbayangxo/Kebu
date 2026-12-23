# Connected Studio worlds — implementation contract

Keep flagship delivery independent. Extend existing business_brand_kits, project_brand_brains, studio_campaign_projects, studio_video_projects, marketplace_creative_assets, creative_asset_library and creative_generation_runs; inspect constraints and application routes before migrations. No production, JOKO or payment changes.

## Shared project graph
Design, Photography, Product, Video, Motion, 3D, Audio, Brand and AI are workspace views, not isolated accounts. A campaign links native editable documents and versioned assets. Opening a photo in Video creates a linked composition reference, not a destructive conversion. Pin revisions for published work; offer explicit update and rollback. Enforce business membership and asset license on every server read/write; test cross-tenant denial. Multiple kits per business, explicit default and active kit, per-document overrides. Never silently rebrand existing work.

## Media generation
Keep structured text provider separate from binary media adapters. Define typed image, video, segmentation, 3D and audio capabilities, provider/model IDs, request validation, asynchronous submit/poll/cancel, idempotency, bounded retries, budget reservation and actual usage reconciliation. Reuse durable generation runs only after checking state semantics. Store outputs in tenant-authorized storage, validate actual MIME/signature/size, prohibit arbitrary remote fetches, preserve source assets, consent and provenance. No fake outputs or success without stored asset. Missing credentials disable only affected capabilities. Provider choice and paid activation require owner approval. Test mocked failure, timeout, duplicate delivery, cancellation and tenant isolation; separately verify real provider output in QA.

## Product Photography
Phone import, crop, exposure, color, editable multi-subject masks, background and shadow layers, batch variants and export. Marketplace Ready uses Kebu-owned category rules: resolution, focus, framing, truthful product appearance, visible defects where relevant, no misleading overlays. Provide actionable fixes and accessible manual review; server-side gate cannot be bypassed by client. Preserve originals and disclose generated backgrounds where relevant.

## Video World
Editing, color, audio, VFX and delivery views on one timeline. Prioritize frame-accurate preview/browser/server export parity, audio sync, multitrack, subtitles, proxies and review before advanced grading and episodic workflows. Verify decoded actual outputs, not just saved JSON.

## Acceptance
Each capability requires unit, authorization, real editor browser and authenticated hosted save/reopen evidence; distinguish local fixtures from hosted passes. Cross-world test: create business kit, edit photo, link to video, animate, export, send to Builder, reopen and verify original remains editable; second business cannot access assets. Asset marketplace: verify existing listing, license, acquisition and creator workflows without payment changes. Keep flagship work moving independently. QA is not visible in connected Supabase inventory; never use production as preview fallback.
