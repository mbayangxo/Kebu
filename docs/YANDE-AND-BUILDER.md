# Yande + Kebu Builder — operate the business, not only the page

**Kebu should help you run the business**, not only hand you website tools.

Maps is **not** a launch prerequisite. Full mapping is later — see `docs/KEBU-MAPS-AND-INFRASTRUCTURE.md`.

---

## Words → full site (Phase One — live)

User: describe the business in words → `POST /api/projects/create-website` `mode: "ai"` → structured `website-v1` pages in Supabase → editor → publish.

Hub: `/create` → **Describe it — Yande builds** → `/create/new?mode=ai`.

AI output is **editable Kebu schema**, never a locked HTML blob. If Anthropic is unset or generation fails, Kebu still creates a **full multi-page draft** from the words and says so honestly (`usedAi: false`).

Then: edit → Shop/products → payments → publish. **Build → Launch → Operate → Grow**.

---

## Yande roles (same Yande, different jobs + permissions)

Do **not** ship one generic chatbot that pretends to do everything.

| Role | Job | Status |
|------|-----|--------|
| **Yande Business** | Advisor/operator for the owner (“what do I do next?”) | Partial — improve + create; no fake ops dashboard |
| **Yande Customer** | Site customer-service agent | **Live, first real slice (2026-12-23)** — real chat on the published site, grounded only in the real Shop catalog + published FAQ/Shipping/Returns/Privacy/Terms pages; refuses to invent facts or take dangerous actions (orders/refunds/payments). Merchant turns it on/off per site in Builder settings. See `docs/KEBU_COMPLETION_REGISTRY.md` §10 for evidence. Not yet done: a knowledge-source picker (it always uses whatever real content exists, with no manual sub-selection), hosted/real-browser verification, and a Playwright test of the widget itself. |
| **Yande Sales** | Recommend / convert | **Live, first real slice (2026-12-23)** — "What sells together" in the Shop → Analytics tab: a deterministic, auditable "frequently bought together" engine over real `shop_order_items` (no ML, no guessing — same philosophy as the Finance insight engine), explained in plain language by Yande. Owner/team-only, read-only. See `docs/KEBU_COMPLETION_REGISTRY.md` §15. Not yet done: a live-storefront recommendation widget (this slice is owner-facing only), and cold-start guidance for a brand-new shop with no order history yet. |
| **Yande Marketing** | Campaigns, landing pages | **Live, first real slice (2026-12-23)** — "Suggest with Yande" for a Reach campaign's headline and creative note, grounded in the real design/page title and, when the destination is one of the creator's own real shops, its real title and currently-active products. Always an editable suggestion, never auto-applied. See `docs/KEBU_COMPLETION_REGISTRY.md` §13. Not yet done: a dedicated landing-page generator, and board-bidding/ranking creative is unchanged. |
| **Yande Finance** | Cash / sales analysis | **Live, first real slice (2026-12-23)** — "Ask about your real numbers" in the Shop → Analytics tab, grounded only in the same real `buildCommerceAnalytics()` orders/revenue/insights the dashboard itself shows; owner/team-only, never customer-facing; cannot take any action (refund, price change). See `docs/KEBU_COMPLETION_REGISTRY.md` §12. Not yet done: cart-abandonment/traffic Q&A, and the originally-imagined "prioritized actions you confirm before Kebu executes" (campaigns, discounts, localized pages). |
| **Yande Research** | Markets, suppliers, grants | **Live, first real slice (2026-12-23)** — "Ask about these listings" on `/opportunity/listings`, grounded only in the real, curated, verified-access-gated Opportunity OS listings matching the page's own current filters; cites each listing's real source, never invents a grant/amount/deadline. See `docs/KEBU_COMPLETION_REGISTRY.md` §14. Sourced only still holds true — no web search, no general knowledge. |
| **Yande Code** | Build apps onto Kebu stack | [Private source-workspace slice](product/KEBU-CODE.md) implemented on development branch; hosted acceptance and store-app runtime remain open |

Dangerous actions (refunds, cancel orders, spend money) require **explicit permission + confirmation**. Never invent product, stock, or shipping facts.

---

## Yande Customer Agent (Builder — first real slice live)

Current shape: a single on/off toggle in Builder's site settings ("Yande — Customer Service"), not yet the originally-imagined per-knowledge-source picker or a separate site/store placement choice — it always reads whatever real catalog + policy/FAQ content the project actually has, and appears only on the published site (not `/store/*`) for now.

Reads **real** Shop catalog (`project_products`) + the project's own published FAQ, Shipping Policy, Returns & Refunds, Privacy Policy and Terms of Service pages, as last published. If a section hasn't been published, the agent says so plainly rather than inventing it. Cannot place orders, issue refunds, cancel orders, or touch payment/account data — those stay explicit, human actions.

Still open: a real knowledge-source picker (products / policies / FAQ / shipping individually), a store-surface placement option, hosted and real-browser verification, and a Playwright test of the widget.

---

## Owner morning (later)

“How is my business doing?” → real sales/orders/questions only. No fake charts.

---

## Maps — delay the hard part

1. Use licensed/open geo where legal; Kebu owns **experience + African datasets + businesses + opportunities**.  
2. Collect Kebu-specific places (verify location, farms, road reports).  
3. Grow Kebu’s own dataset.  
4. Infrastructure independence last.

Launch order (do not skip to Maps): Kebu ID → Business → Builder → Yande (words + improve) → Customer Agent → Mail → Search → B2B → Opportunity OS → Jobs/Network → **Maps** → Cloud.

---

## Killer journey (north star, one slice at a time)

“I want to sell shea butter” → Yande helps: suppliers (later) → business → **website from words** → store → email → payments → customer agent (later) → wholesale/grants → Maps layers last.
