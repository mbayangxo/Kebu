/**
 * Real-shaped schema for the "bring your existing store onto Kebu" flow —
 * enough of businesses/kebu_ids/business_members/business_owners/
 * business_status_history/registration_progress/business_readiness_scores/
 * business_create_idempotency/business_audit_logs (lib/kebu-id/create-registration.ts),
 * projects/project_pages/project_sections/website_versions/deployments
 * (lib/create/persist-site.ts, lib/create/go-live.ts) and site_subscriptions
 * (lib/billing/subscriptions.ts) for those real, unmodified functions to run
 * against a genuine Postgres engine (PGlite) end to end. Finishes by applying
 * this change's two real POS migration files verbatim, same as
 * tests/pos/pos-database-fixture.ts, so the onboarded store's register is
 * checked against the actual pos_* functions, not a reimplementation.
 */
import { readFileSync } from "node:fs";

const sql = (path: string) => readFileSync(path, "utf8");

export async function setupStoreOnboardingDatabase(db: { exec: (sql: string) => Promise<unknown> }) {
  await db.exec(`
    create schema auth;
    create table auth.users(id uuid primary key default gen_random_uuid(), email text);
    create function auth.uid() returns uuid language sql stable
      as $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;

    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    grant usage on schema public, auth to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;

    -- lib/kebu-id/create-registration.ts + registration-schema.ts (SAFE_REGISTRATION_FIELDS)
    create table public.businesses(
      id uuid primary key default gen_random_uuid(),
      public_kebu_id text not null unique,
      legal_name text not null,
      trading_name text,
      country_code text not null,
      region text,
      category text not null,
      description text not null,
      business_email text,
      business_phone text,
      website text,
      legal_structure text,
      logo_url text,
      registration_status text not null default 'draft',
      lifecycle_status text not null default 'draft',
      verification_level integer not null default 1,
      created_by uuid not null references auth.users(id),
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    create table public.kebu_ids(
      business_id uuid not null references public.businesses(id) on delete cascade,
      public_kebu_id text not null,
      created_at timestamptz not null default now()
    );

    create table public.business_members(
      business_id uuid not null references public.businesses(id) on delete cascade,
      user_id uuid not null references auth.users(id) on delete cascade,
      role text not null,
      status text not null default 'active',
      created_at timestamptz not null default now(),
      primary key (business_id, user_id)
    );

    create table public.business_owners(
      id uuid primary key default gen_random_uuid(),
      business_id uuid not null references public.businesses(id) on delete cascade,
      full_name text not null,
      email text,
      ownership_percent numeric not null,
      is_primary_founder boolean not null default false,
      user_id uuid references auth.users(id),
      created_at timestamptz not null default now()
    );

    create table public.business_status_history(
      id uuid primary key default gen_random_uuid(),
      business_id uuid not null references public.businesses(id) on delete cascade,
      from_status text,
      to_status text not null,
      actor_user_id uuid references auth.users(id),
      note text,
      created_at timestamptz not null default now()
    );

    create table public.registration_progress(
      id uuid primary key default gen_random_uuid(),
      business_id uuid not null references public.businesses(id) on delete cascade,
      step_key text not null,
      label text not null,
      sort_order integer not null,
      is_complete boolean not null default false,
      completed_at timestamptz
    );

    create table public.business_readiness_scores(
      id uuid primary key default gen_random_uuid(),
      business_id uuid not null references public.businesses(id) on delete cascade,
      score_value integer not null,
      score_band text,
      confidence_level text,
      model_version text,
      explanation text,
      missing_items jsonb,
      helping_factors jsonb,
      limiting_factors jsonb,
      previous_score_id uuid,
      calculated_at timestamptz not null default now()
    );

    create table public.business_create_idempotency(
      user_id uuid not null references auth.users(id),
      idempotency_key text not null,
      business_id uuid not null references public.businesses(id) on delete cascade,
      created_at timestamptz not null default now(),
      primary key (user_id, idempotency_key)
    );

    create table public.business_audit_logs(
      id uuid primary key default gen_random_uuid(),
      business_id uuid not null references public.businesses(id) on delete cascade,
      actor_user_id uuid references auth.users(id),
      action text not null,
      metadata jsonb,
      created_at timestamptz not null default now()
    );

    -- lib/create/persist-site.ts + lib/create/go-live.ts + the real
    -- projects columns those two files read/write (004/008/022 + category,
    -- site_visibility family used by /api/public/shop/browse).
    create table public.projects(
      id uuid primary key default gen_random_uuid(),
      owner_id uuid not null references auth.users(id) on delete cascade,
      business_id uuid references public.businesses(id),
      title text not null,
      project_type text not null default 'website',
      status text not null default 'draft',
      subdomain text unique,
      locale text,
      country_code text,
      category text,
      description text,
      visual_direction text,
      theme jsonb,
      source text,
      template_id uuid,
      document_schema_version text,
      site_visibility text,
      site_password_enabled boolean not null default false,
      site_launch_at timestamptz,
      seo jsonb,
      site_chrome jsonb,
      published_at timestamptz,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    create table public.project_pages(
      id uuid primary key default gen_random_uuid(),
      project_id uuid not null references public.projects(id) on delete cascade,
      slug text not null,
      title text not null,
      sort_order integer not null default 0,
      device_layouts jsonb
    );

    create table public.project_sections(
      id uuid primary key default gen_random_uuid(),
      page_id uuid not null references public.project_pages(id) on delete cascade,
      parent_id uuid,
      section_type text not null,
      sort_order integer not null default 0,
      props jsonb
    );

    create table public.website_versions(
      id uuid primary key default gen_random_uuid(),
      project_id uuid not null references public.projects(id) on delete cascade,
      version_number integer not null,
      label text,
      snapshot jsonb,
      created_by uuid references auth.users(id),
      created_at timestamptz not null default now()
    );

    create table public.deployments(
      id uuid primary key default gen_random_uuid(),
      project_id uuid not null references public.projects(id) on delete cascade,
      subdomain text not null,
      snapshot jsonb,
      status text not null,
      published_by uuid references auth.users(id),
      public_path text,
      published_at timestamptz
    );

    -- lib/billing/subscriptions.ts (getActiveSiteSubscription / ensureFreeHostingEntitlement)
    create table public.site_subscriptions(
      id uuid primary key default gen_random_uuid(),
      project_id uuid not null references public.projects(id) on delete cascade,
      owner_id uuid not null references auth.users(id),
      status text not null,
      amount_usd_cents integer not null default 0,
      period_start timestamptz,
      period_end timestamptz,
      joko_reference text,
      joko_payment_id text,
      plan text,
      billing_interval text,
      tier text,
      autopay_enabled boolean not null default false,
      next_billing_at timestamptz,
      pending_checkout_url text,
      last_renewal_attempt_at timestamptz
    );

    -- lib/create/project-products.ts's PRODUCT_SELECT — real columns, so the
    -- first insert attempt succeeds without exercising its schema-drift
    -- fallback chain (that chain is this file's own concern, not this flow's).
    create table public.project_products(
      id uuid primary key default gen_random_uuid(),
      project_id uuid not null references public.projects(id) on delete cascade,
      business_id uuid references public.businesses(id),
      name text not null,
      description text not null default '',
      price_label text not null default '',
      price_xof integer,
      upc text unique,
      sku text unique,
      track_stock boolean not null default false,
      stock_qty integer,
      is_subscription boolean not null default false,
      subscription_interval text,
      has_variants boolean not null default false,
      image_url text not null default '',
      whatsapp_order_message text not null default '',
      sort_order integer not null default 0,
      is_active boolean not null default true,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    );

    create table public.project_product_variants(
      id uuid primary key default gen_random_uuid(),
      project_id uuid not null references public.projects(id) on delete cascade,
      product_id uuid not null references public.project_products(id) on delete cascade,
      name text not null default '',
      option1 text not null default '',
      option2 text not null default '',
      option3 text not null default '',
      price_label text not null default '',
      price_xof integer,
      sku text,
      stock_qty integer,
      is_active boolean not null default true
    );

    create function public.set_updated_at() returns trigger language plpgsql as
      $$begin new.updated_at := now(); return new; end$$;
  `);

  // The real shop_orders table (migrations_archive/legacy/039) — the POS
  // migration below widens its channel/payment_provider check constraints,
  // which requires the real table/columns to exist, not a stand-in. Same
  // later-migration columns tests/pos/pos-database-fixture.ts adds by hand
  // (migrations_archive/legacy/{041,043,051}, not replayed here in full).
  await db.exec(sql("supabase/migrations_archive/legacy/039_shop_orders.sql"));
  await db.exec(`
    alter table public.shop_orders
      add column payment_preference text not null default 'whatsapp',
      add column payment_status text check (payment_status is null or payment_status in ('unpaid','awaiting_payment','paid','failed','refunded')),
      add column payment_provider text,
      add column provider_reference text,
      add column provider_payment_id text,
      add column joko_reference text,
      add column joko_payment_id text,
      add column amount_xof integer;
  `);

  // This change's own two real POS migrations, applied verbatim — same
  // convention as tests/pos/pos-database-fixture.ts.
  await db.exec(sql("supabase/migrations/20261129130100_kebu_pos_devices_and_staff.sql"));
  await db.exec(sql("supabase/migrations/20261129130200_kebu_pos_catalog_and_checkout.sql"));
}
