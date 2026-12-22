-- Shop Analytics funnel correctness (Dec 2026 completion task).
--
-- Root cause #1: site_analytics_events.event_type's CHECK constraint
-- (migration 032, supabase/migrations_archive/legacy/032_site_analytics.sql)
-- was only ever ('pageview','vital','error','perf'). No migration since then
-- widened it, yet lib/create/site-analytics.ts's zod schema and
-- lib/shop/shop-analytics-events.ts's trackShopEvent() have been emitting
-- 'product_view' / 'add_to_cart' / 'checkout_start' / 'purchase' from the
-- public storefront since the Shop funnel beacons were added — every one of
-- those inserts would have been rejected by Postgres on a correctly
-- constrained database. Fix it for real, and add the renamed
-- 'order_submitted' event type (see lib/shop/commerce-insights.ts's header
-- comment for why "purchase" was renamed — it was never a payment signal).
--
-- Root cause #2 (the actual funnel bug): Shop Analytics' "purchases" count
-- was read straight from this client beacon instead of from
-- shop_orders.payment_status / shop_payment_ledger_events — the one place a
-- webhook-verified payment is ever recorded. That is an application-layer fix
-- (lib/shop/commerce-insights.ts, app/api/projects/[id]/shop-analytics/route.ts);
-- this migration only fixes the schema so the behavioral beacons can be
-- written and read honestly for what they actually are (directional
-- top-of-funnel signal), never as payment truth.

do $$
begin
  if to_regclass('public.site_analytics_events') is null then
    return;
  end if;

  if exists (
    select 1 from pg_constraint where conname = 'site_analytics_events_event_type_check'
  ) then
    alter table public.site_analytics_events drop constraint site_analytics_events_event_type_check;
  end if;

  alter table public.site_analytics_events
    add constraint site_analytics_events_event_type_check
    check (event_type in (
      'pageview', 'vital', 'error', 'perf',
      'product_view', 'add_to_cart', 'checkout_start',
      'order_submitted',
      -- Deprecated alias of 'order_submitted' — accepted so an already-cached
      -- client bundle or an already-stored row never fails to write/read.
      -- Never emitted by current code.
      'purchase'
    ));
end $$;

-- Authoritative money funnel, derived only from shop_orders.payment_status and
-- the shop_payment_ledger_events ledger that complete_shop_payment (and the
-- reviewed refund RPCs) write to idempotently — never from a client beacon.
-- This mirrors the definitions in lib/shop/commerce-insights.ts exactly (see
-- its header comment for the full taxonomy) so a direct SQL consumer (future
-- Kebu Score inputs, an ops dashboard, a support query) cannot drift from what
-- the owner-facing Analytics screen shows. Read-only / stable — no writes.
create or replace function public.shop_payment_funnel(p_project_id uuid, p_since timestamptz default null)
returns table(
  orders_created bigint,
  pending_payment bigint,
  abandoned_payment bigint,
  failed_payment bigint,
  paid_orders bigint,
  partially_refunded_orders bigint,
  refunded_orders bigint,
  unpaid_orders bigint,
  gross_revenue_xof bigint,
  refunded_xof bigint,
  net_revenue_xof bigint
)
language sql
security definer
stable
set search_path = public
as $$
  with scoped as (
    select o.*
      from public.shop_orders o
     where o.project_id = p_project_id
       and (p_since is null or o.created_at >= p_since)
  ),
  refunds as (
    select order_id, coalesce(sum(amount_xof), 0)::bigint as refunded_xof
      from public.shop_payment_ledger_events
     where project_id = p_project_id
       and event_type = 'refunded'
       and order_id in (select id from scoped)
     group by order_id
  ),
  -- Same 60-minute payment-session TTL as
  -- ABANDONED_PAYMENT_THRESHOLD_MINUTES in lib/shop/commerce-insights.ts
  -- (reserve_shop_checkout's p_ttl_minutes clamp).
  classified as (
    select
      s.id,
      s.payment_status,
      coalesce(s.amount_xof, 0)::bigint as amount_xof,
      coalesce(r.refunded_xof, 0) as refunded_xof,
      (s.payment_status = 'awaiting_payment'
        and coalesce(s.updated_at, s.created_at) <= now() - interval '60 minutes') as is_abandoned
    from scoped s
    left join refunds r on r.order_id = s.id
  )
  select
    (select count(*) from classified)::bigint,
    (select count(*) from classified where payment_status = 'awaiting_payment' and not is_abandoned)::bigint,
    (select count(*) from classified where is_abandoned)::bigint,
    (select count(*) from classified where payment_status = 'failed')::bigint,
    (select count(*) from classified where payment_status = 'paid')::bigint,
    (select count(*) from classified where payment_status = 'paid' and refunded_xof > 0)::bigint,
    (select count(*) from classified where payment_status = 'refunded')::bigint,
    (select count(*) from classified where payment_status is null or payment_status = 'unpaid')::bigint,
    (select coalesce(sum(amount_xof), 0) from classified where payment_status in ('paid', 'refunded'))::bigint,
    (select coalesce(sum(refunded_xof), 0) from classified)::bigint,
    greatest(0,
      (select coalesce(sum(amount_xof), 0) from classified where payment_status in ('paid', 'refunded'))
      - (select coalesce(sum(refunded_xof), 0) from classified)
    )::bigint;
$$;

revoke all on function public.shop_payment_funnel(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.shop_payment_funnel(uuid, timestamptz) to service_role;

notify pgrst, 'reload schema';
