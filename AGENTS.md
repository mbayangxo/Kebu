<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Kebu

**Fresh-session continuity gate:** before editing, run `npm run workspace:check` and read `docs/WORKSPACE_CONTINUITY.md`. Fetch and reconcile the durable working branch; do not develop from a behind/diverged checkout or assume chat summaries are Git evidence. Preserve local changes. Push and verify reviewed checkpoints before pausing; never force-push or rewrite authors.

**Authoritative product law:** `docs/product/PRODUCT_RULES.md` — read before modifying the application.

## Owner clarification — real businesses and builds (December 2026)

Read this before brand audits, template cleanup, demos, migrations or releases. KEBU is the platform. The following are actual intended customers and separate brand projects built USING KEBU. Project identity is owner-confirmed; implementation, existence of a saved workspace, deployment and acceptance must each be verified independently. Never infer absence from a generic directory name or infer completion from a template.

- **K-Direction / K Direction / KDirection** is the music label. Its own website (www.k-direction.com) uses an airline / Taking Flight concept, K → arrow → plane, KD001 and May Lècor. It is also the first private TAKK hosting pilot. Look at `lib/create/kdirection-site-pages.ts`, `lib/create/kdirection-defaults.ts`, `app/components/create/kdirection-layout.tsx` and `kebu-sites/k-direction/`. Shared Builder templates are not the label's saved project. Do not delete the project, treat the label as an external template vendor or automatically distribute its identity and assets.
- **May Lècor / May Lecor / maylecor / May's site** is the artist website at www.maylecor.com, distinct from the label. Search `maylecor`, `portfolio:maylecor`, `maylecor-home`, and legacy `legally-blonde-hero`. Start with `app/components/create/maylecor-layout.tsx`, `lib/create/maylecor-russian-hero.ts`, `tests/create/maylecor-russian-hero.test.ts`. https://www.behance.net/gallery/189327258/longrid-blondinka-v-zakone is the motion/scroll reference, NOT final copy, photos or branding. Verify real links, artist content, parallax, timing, responsive editing, save/reload, published snapshot and live domain. Never publish a fixture or overwrite a saved project with a seed.
- **YANMAY (also transcribed Yanmei)** is a food invention, manufacturing and retail company. Track its public website, customer ordering/rewards app and private operations software separately. Scope: supplier invoices → ingredient lots → confidential recipe versions and actual batch costs → production, quality, waste and stock → store / kiosk / app orders → kitchen, pickup or delivery → payment, refund and loyalty reconciliation. A generic inventory module is not the finished YANMAY app. Do not start a separate hardcoded ordering platform.
- **LATJOR / Lat Jor / LAT JOR** is a distinct premium grocery and lifestyle brand. Track its storefront, digital shopping experience and private retail software (catalog, sourcing, packaging, inventory, pricing, orders and fulfillment). Separate it from YANMAY, Fanta's and SUNU KËR. Each controls its catalog, staff, ledgers, brand assets and marketplace enrollment. JELI is a separate potential delivery/software partner, not a presumed live integration.
- **DKLNS** (management and PR), **NDAO AN House** (production, TV direction), **OUEST** and **TAKK** each have separate site briefs. Do not merge their identities or assume the TV direction belongs to K-Direction.

**Platform boundary:** Keep reusable commerce logic in `lib/retail-ops`; preserve immutable historical migration names (including yanmay_). Scope features by authorized workspace, membership and capabilities, never by brand string. Keep private content out of public starter kits. Test tenant isolation with two unrelated businesses. Map each domain to its actual workspace, project and release before changes; record evidence or mark unknown. Do not create duplicate projects because a branch lacks data.

**KEBU must create apps, not only websites.** Acceptance: an ordinary user describes an app in KEBU Code, edits the working source, designs it in Studio, connects authorized store data and server actions, tests a private build, publishes and rolls back a version on TAKK, and can separately apply for reviewed opt-in Exchange distribution. Validate inventory, checkout, loyalty and refund workflows for a store app. A website preview, generated mockup or marketplace listing alone is not app runtime proof. Native packaging and store approval are separate gates. YANMAY is a future proving customer, not a prerequisite for general app creation.

**Infrastructure direction:** Linguère, Senegal is the intended primary site for owner-operated TAKK cloud. Study solar, storage, backup power, independent fiber and a below-grade or earth-sheltered design versus an above-ground modular pilot. Model heat rejection, dust, groundwater, drainage, fire safety and maintenance before choosing construction. Plan five geographically independent locations total as a working assumption, with tested restore and failover; no sites are represented as provisioned. A rented European QA host is temporary. Preserve the seven completion priorities in `KEBU_PRIORITIES.md` on branch `work/kebu-priorities-refunds-dec12`.

## Core instruction (strict)

- **Do not optimize for producing code quickly.** Optimize for a **correct, polished, maintainable** product.
- **Do not confuse visual completeness with functional completeness.**
- **Do not create placeholders where real functionality is required.**
- **Do not silently simplify requirements.**
- **Do not move past a broken feature** — stop and repair dependencies first.
- When something fails: root cause → fix → regression test (`docs/product/BUG_PROTOCOL.md`).
- Before any feature is complete: verify from the **user’s perspective in the running application** (`docs/product/QUALITY_GATE.md`).
- **Standard:** Would a demanding user perceive this as a **professionally built product**?

Production African productivity / commerce / discovery / opportunity cloud (Phase One focus). Follow `.cursor/rules/` (**product architect**, **no fake functionality**, master engineering, constitution, core architecture, ecosystem, builder next-gen, vertical-slice, Kebu ID, Kebu Score, Opportunity OS).

## Five specifications (major work)

1. **Product** — `docs/product/PRODUCT_RULES.md` + area specs  
2. **Visual** — `docs/product/DESIGN_SYSTEM.md`  
3. **Interaction** — `docs/product/UX_SPECIFICATION.md` · `docs/screens/`  
4. **Engineering** — `docs/product/KEBU-MASTER-ENGINEERING-INSTRUCTION.md`  
5. **Completion** — `docs/product/DEFINITION_OF_DONE.md` · `docs/product/QUALITY_GATE.md`

**Never say “Build Canva/Shopify/Spotify.”** Say **“[Our product] at Canva-level quality”** — reference dossiers in `docs/reference/`, not category nouns.

- **Thesis:** Africa’s productivity cloud under one **Kebu** umbrella — **Build for everyone. Empower Africans with more.** Not an African Shopify clone. Architecture: `docs/KEBU-CORE-PRODUCT-ARCHITECTURE.md` · Global access: `docs/product/KEBU-GLOBAL-ACCESS-PHILOSOPHY.md`. Maps + sovereignty: `docs/KEBU-MAPS-AND-INFRASTRUCTURE.md`.
- **Yande** = Kebu AI; Maps = practical navigation first, then African intelligence layers.
- **Framing:** next-gen **African commerce + website OS** — `docs/product/KEBU-BUILDER-NEXT-GEN.md` · **Product thinking (not visual clone):** `docs/product/KEBU-BUILDER-PRODUCT-THINKING.md` · **Template Intelligence:** `docs/product/KEBU-TEMPLATE-INTELLIGENCE.md` · **Design quality:** `docs/product/KEBU-DESIGN-QUALITY-STANDARD.md` · **Builder interaction/UX standard (read before touching any Builder UI — panels, z-index, save states, density):** `docs/product/KEBU-BUILDER-UX-STANDARD.md` · **Cursor paste:** `docs/product/CURSOR-BUILDER-INSTRUCTION.md` · **Reference dossiers + screenshots:** `docs/reference/` (never assume agent knows Shopify/Spotify/Canva from names).
- **Audience:** African youth — plain language, next-action UX, mobile/low-bandwidth reality.
- **Kebu ID** = business identity · **Kebu Score / KA Score** = business score · **One Kebu Account** = **one identity** for Search, Mail, Builder, Cloud, Analytics, Business — not separate product logins. `docs/product/KEBU-UNIFIED-ACCOUNT.md` · Personal + Business: `docs/product/KEBU-ACCOUNT-MODEL.md` · **Opportunity OS** = standalone explore (API-connected) · **Kebu Opportunity OS** = for-you in Kebu — **not** Builder.
- **Pricing:** youth-affordable tiers — Free/$0 · Starter $2 · **Shop $5 (hero)** · Business $10 · Pro $20 · Student $1 — `docs/product/KEBU-PRICING.md`. Personal Kebu FREE. Multi-revenue beyond subscription; capability tiers ≠ punishment for success.
- **Kebu + RECT:** Kebu **builds and operates**; RECT **creates culture** — interlocked via Reach, Search Culture index, Create Store → Builder. **Kebu is not the media company.** `docs/product/KEBU-RECT-ECOSYSTEM.md`
- **Kebu Search** = **economic discovery engine** (not African Google) — real crawl/index/rank; entity/opportunity-centric results; AI on top with citations — **never chat-as-search**. `docs/product/KEBU-SEARCH.md` · `docs/product/KEBU-ECONOMIC-DISCOVERY.md`
- **No watching** = Kebu brand principle — learn by **building**, not lecture courses. Spec: `docs/product/KEBU-NO-WATCHING.md`.
- **Full-stack only** — end-to-end always connected. **Product Architect Phase before code:** `docs/product/KEBU-PRODUCT-ARCHITECT-PHASE.md`. **Master engineering:** `docs/product/KEBU-MASTER-ENGINEERING-INSTRUCTION.md`. Work **one vertical slice** → **Design QA** → **adversarial audit** → repair → next slice.
- **No MVP-looking UI** — final design language even for early slices; **fewer complete features > many fake screens** (see Product Architect Phase).
- **Bugs:** discover → reproduce → root-cause fix → regress; never ignore. **Never hide errors** for a functional-looking UI. **Stop and repair broken dependencies** before stacking new slices.
- **CI gate chain** — `npm run ci` before done: TypeScript → Lint → Tests → Build; **deployment stops on failure** — `docs/CI_PIPELINE.md` · `kebu-ci-gate.mdc`
- **Nothing “built”** until UI + logic + DB + auth + permissions + errors + backend tested E2E — `docs/product/DEFINITION_OF_DONE.md`

- **Status before coding:** read `docs/IMPLEMENTATION_STATUS.md`; update it when a slice reaches IMPLEMENTED / TESTED.

Human constitution: `docs/KEBU-CONSTITUTION.md` · Architecture: `docs/KEBU-CORE-PRODUCT-ARCHITECTURE.md` · **CI:** `docs/CI_PIPELINE.md` · **Deploy:** `docs/DEPLOYMENT.md` · **Folder structure:** `docs/FOLDER_STRUCTURE.md` · **Kebu + RECT:** `docs/product/KEBU-RECT-ECOSYSTEM.md` · **Economic discovery:** `docs/product/KEBU-ECONOMIC-DISCOVERY.md` · **Unified account:** `docs/product/KEBU-UNIFIED-ACCOUNT.md` · **Account model:** `docs/product/KEBU-ACCOUNT-MODEL.md` · **Kebu Mail:** `docs/product/KEBU-MAIL.md` (IN PROGRESS — personal/business Mail and provider paths exist; hosted delivery/domain acceptance open) · **Pricing:** `docs/product/KEBU-PRICING.md` · Studio: `docs/product/KEBU-STUDIO.md` · Maps/infra: `docs/KEBU-MAPS-AND-INFRASTRUCTURE.md` · Ecosystem: `docs/KEBU-ECOSYSTEM.md` · Builder: `docs/product/KEBU-BUILDER-NEXT-GEN.md` · Search: `docs/product/KEBU-SEARCH.md` · **No watching:** `docs/product/KEBU-NO-WATCHING.md` · Opportunity OS: `docs/OPPORTUNITY-OS-MASTER-SPEC.md` · Kebu Opportunity OS: `docs/KEBU-OPPORTUNITY-OS.md` · **Live status:** `docs/IMPLEMENTATION_STATUS.md`
