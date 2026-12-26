# Production schema verification — 2026-12-26

Owner directive: for the D38 missing-migration finding, "prepare a read-only schema verification and a tested forward-migration release plan. Do not mutate the hosted production database without authorization."

## 1. Read-only verification performed

Run directly against the real live hosted project (`tnygqgcqlnlsmjpygrca`, "Kebu", `us-west-2`) via the Supabase MCP tools — which reach the hosted project independently of this sandbox's own direct-Postgres DNS limitation (`ENOTFOUND` against the old project ref documented elsewhere in this session). Every query below is `SELECT`-only; nothing was written.

| Check | Query | Result |
|---|---|---|
| Tables exist | `information_schema.tables` for `project_blog_posts`, `shop_gift_cards`, `product_reviews`, `shop_subscriptions` | **All four exist.** |
| `shop_orders` columns exist | `information_schema.columns` for `refunded_at`, `refund_note` | **Both exist.** |
| RLS policies match | `pg_policies` for the four tables | **Functionally identical** to the new migration's policies — same owner-check `EXISTS` subquery against `projects.owner_id = auth.uid()`, same public-read predicates (`status = 'published'` for blog posts, `status = 'approved'` for reviews), same policy names. |

**Conclusion: production was never broken by this gap.** The D38 finding (no canonical migration creates this schema, because the original `066_remaining_slices.sql` was archived rather than re-authored forward) is real and was correctly fixed for **local/fresh-bootstrap environments** — a brand-new local Supabase stack, or any future from-scratch environment that replays `supabase/migrations/` in order, would hit the same four 500s this session found, because the archived file is outside that replay path. But the live hosted project already has this schema from whenever it was originally applied, long before the 2026-09-19 migration-history reconciliation — that reconciliation only reconciled the *local executable directory* against production's *already-applied* history; it never implies production itself regressed. The earlier note in this session that this "may mean these four features are broken in production right now" was a reasonable inference made without hosted access, and it was wrong — retracted in the D38 ledger row rather than left standing uncorrected.

## 2. Forward-migration release plan (prepared, not applied)

Migration file: `supabase/migrations/20261226050000_remaining_commerce_and_blog_slices.sql`, on `feature/yande-provider-architecture` at commit `a30085da`. Already tested end-to-end against real local Postgres (D38).

**Why it's still worth landing on production even though nothing is missing there:** every statement is defensively idempotent (`create table if not exists`, `add column if not exists`, `drop policy if exists` + `create policy`) specifically so it's safe to run against an environment that already has a subset — or all — of this schema. Applying it to production would:
- No-op on all four `CREATE TABLE IF NOT EXISTS` statements (tables already exist).
- No-op on both `ADD COLUMN IF NOT EXISTS` statements (columns already exist).
- Briefly drop and recreate each of the 6 RLS policies on these tables. Verified above that the recreated policy bodies are functionally identical to what's already live — this is not a behavior change, but it is not a true no-op either: there is a sub-transaction window where the old policy name doesn't exist and the new one isn't yet created. RLS itself stays enabled throughout (never fully open), and this is the same `drop policy if exists` pattern already used elsewhere in this repository's own migrations — but it's still real DDL against a live table, not nothing.
- Correctly skip the two changes the migration's own header explains are already superseded on both local and production (the `project_sections_section_type_check` and `shop_orders.payment_status_check` rewrites) — neither statement is in this file, so there's no risk of it narrowing production's current, wider constraints.

**Pre-flight checklist for whoever the owner authorizes to apply this:**
1. Re-run this same read-only verification immediately before applying, in case anything has changed since 2026-12-26.
2. Apply during low-traffic hours given the brief policy-recreation window on 4 live tables.
3. Have the rollback ready: since every statement is additive/idempotent, rollback is simply "don't apply it" — there is no destructive step to undo.
4. Confirm `supabase/MIGRATION_HISTORY.md`'s ledger is updated to record this migration as applied, so the reconciliation discipline that caused this exact gap doesn't repeat.

**Not performed, per explicit instruction:** this migration has not been applied to production. This document is the release plan only.
