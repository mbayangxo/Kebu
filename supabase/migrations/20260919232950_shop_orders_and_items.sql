-- Promotes the shop_orders/shop_order_items/shop_cart_drafts foundation
-- into the canonical, executable migration set. It was never promoted
-- before this; confirmed by a real from-scratch replay against a local
-- Supabase CLI stack, which fails at this exact point (right after
-- 20260919233000_add_query_informed_fk_indexes.sql) with "relation
-- public.shop_order_items does not exist" without it.
--
-- Sources, each verbatim except as noted, in their own original apply
-- order (the inline comments in these legacy files cross-reference this
-- same order: "Apply after 039/041/042", "Apply after shop orders (039+)"):
--   migrations_archive/legacy/039_shop_orders.sql           (shop_orders)
--   migrations_archive/legacy/041_shop_payment_preference.sql
--   migrations_archive/legacy/042_shop_customers_email.sql
--   migrations_archive/legacy/043_shop_joko_payment.sql     (JOKO column
--     names only — price_xof/payment_status/joko_reference/joko_payment_id
--     — no credentials, no live call; the real JOKO integration code this
--     column feeds is lib/shop/*, untouched by this migration)
--   migrations_archive/legacy/044_shop_discount_codes.sql
--   migrations_archive/legacy/045_shop_product_codes.sql
--   migrations_archive/legacy/046_shop_cart_order_items.sql (shop_order_items,
--     shop_cart_drafts)
-- Deliberately NOT promoted here: 040_aesthetics_marketplace.sql (unrelated
-- feature — Aesthetics marketplace — that happens to be numbered in this
-- range; nothing in the canonical chain up to this point needs it) and the
-- non-variant parts of 064_creation_stack_slices.sql (collections, a
-- duplicate business_brand_kits, form submissions, design/section type
-- widening, builder_schema_meta) — only its project_product_variants table
-- and the two columns it adds to shop_order_items are promoted below,
-- because 20260919233000_add_query_informed_fk_indexes.sql needs
-- shop_order_items.variant_id specifically; the rest of 064 is a separate,
-- later concern to promote if and when something canonical actually
-- requires it.

-- 039_shop_orders.sql
create table if not exists public.shop_orders (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  product_id uuid references public.project_products(id) on delete set null,
  product_name text not null check (char_length(trim(product_name)) between 1 and 120),
  price_label text not null default '' check (char_length(price_label) <= 60),
  quantity integer not null default 1 check (quantity between 1 and 20),
  customer_name text not null check (char_length(trim(customer_name)) between 1 and 80),
  customer_phone text not null check (char_length(trim(customer_phone)) between 8 and 24),
  customer_note text not null default '' check (char_length(customer_note) <= 400),
  status text not null default 'pending'
    check (status in ('pending', 'contacted', 'fulfilled', 'cancelled')),
  channel text not null default 'whatsapp'
    check (channel in ('whatsapp')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists shop_orders_project_idx
  on public.shop_orders (project_id, created_at desc);

create index if not exists shop_orders_product_idx
  on public.shop_orders (product_id)
  where product_id is not null;

alter table public.shop_orders enable row level security;

drop policy if exists "Owners read shop_orders" on public.shop_orders;
create policy "Owners read shop_orders"
  on public.shop_orders for select
  using (
    exists (
      select 1 from public.projects p
      where p.id = shop_orders.project_id and p.owner_id = auth.uid()
    )
  );

drop policy if exists "Owners update shop_orders" on public.shop_orders;
create policy "Owners update shop_orders"
  on public.shop_orders for update
  using (
    exists (
      select 1 from public.projects p
      where p.id = shop_orders.project_id and p.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.projects p
      where p.id = shop_orders.project_id and p.owner_id = auth.uid()
    )
  );

drop trigger if exists shop_orders_set_updated_at on public.shop_orders;
create trigger shop_orders_set_updated_at
  before update on public.shop_orders
  for each row execute function public.set_updated_at();

-- 041_shop_payment_preference.sql
alter table public.shop_orders
  add column if not exists payment_preference text not null default 'whatsapp';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'shop_orders_payment_preference_check'
  ) then
    alter table public.shop_orders
      add constraint shop_orders_payment_preference_check
      check (
        payment_preference in (
          'whatsapp',
          'cod',
          'mobile_money',
          'card',
          'paypal',
          'joko'
        )
      );
  end if;
end $$;

-- 042_shop_customers_email.sql
alter table public.shop_orders
  add column if not exists customer_email text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'shop_orders_customer_email_check'
  ) then
    alter table public.shop_orders
      add constraint shop_orders_customer_email_check
      check (
        customer_email is null
        or char_length(trim(customer_email)) between 3 and 254
      );
  end if;
end $$;

create index if not exists shop_orders_customer_email_idx
  on public.shop_orders (project_id, customer_email)
  where customer_email is not null;

-- 043_shop_joko_payment.sql — column names only; the real JOKO call sites
-- this schema feeds live in lib/shop/*, which this migration does not touch.
alter table public.project_products
  add column if not exists price_xof integer
  check (price_xof is null or price_xof >= 0);

alter table public.shop_orders
  add column if not exists payment_status text not null default 'unpaid';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'shop_orders_payment_status_check'
  ) then
    alter table public.shop_orders
      add constraint shop_orders_payment_status_check
      check (
        payment_status in ('unpaid', 'awaiting_payment', 'paid', 'failed')
      );
  end if;
end $$;

alter table public.shop_orders
  add column if not exists joko_reference text,
  add column if not exists joko_payment_id text,
  add column if not exists amount_xof integer
  check (amount_xof is null or amount_xof >= 0);

create index if not exists shop_orders_joko_reference_idx
  on public.shop_orders (joko_reference)
  where joko_reference is not null;

-- 044_shop_discount_codes.sql
create table if not exists public.shop_discount_codes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  business_id uuid references public.businesses(id) on delete set null,
  code text not null,
  percent_off integer not null check (percent_off >= 1 and percent_off <= 90),
  is_active boolean not null default true,
  max_uses integer check (max_uses is null or max_uses >= 1),
  uses_count integer not null default 0 check (uses_count >= 0),
  starts_at timestamptz,
  ends_at timestamptz,
  campaign_id uuid references public.business_email_campaigns(id) on delete set null,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, code)
);

create index if not exists shop_discount_codes_project_idx
  on public.shop_discount_codes (project_id, is_active);

alter table public.shop_orders
  add column if not exists discount_code text,
  add column if not exists discount_percent integer
    check (discount_percent is null or (discount_percent >= 1 and discount_percent <= 90)),
  add column if not exists amount_xof_before_discount integer
    check (amount_xof_before_discount is null or amount_xof_before_discount >= 0);

alter table public.business_email_campaigns
  add column if not exists discount_code_id uuid
    references public.shop_discount_codes(id) on delete set null;

alter table public.shop_discount_codes enable row level security;

drop policy if exists "Owners manage shop discount codes" on public.shop_discount_codes;
create policy "Owners manage shop discount codes"
  on public.shop_discount_codes for all
  using (
    exists (
      select 1 from public.projects p
      where p.id = shop_discount_codes.project_id
        and p.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.projects p
      where p.id = shop_discount_codes.project_id
        and p.owner_id = auth.uid()
    )
  );

drop trigger if exists shop_discount_codes_set_updated_at on public.shop_discount_codes;
create trigger shop_discount_codes_set_updated_at
  before update on public.shop_discount_codes
  for each row execute function public.set_updated_at();

-- 045_shop_product_codes.sql
alter table public.project_products
  add column if not exists upc text,
  add column if not exists sku text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'project_products_upc_len'
  ) then
    alter table public.project_products
      add constraint project_products_upc_len
      check (upc is null or char_length(trim(upc)) between 4 and 32);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'project_products_sku_len'
  ) then
    alter table public.project_products
      add constraint project_products_sku_len
      check (sku is null or char_length(trim(sku)) between 1 and 40);
  end if;
end $$;

create unique index if not exists project_products_project_upc_uidx
  on public.project_products (project_id, upc)
  where upc is not null;

create unique index if not exists project_products_project_sku_uidx
  on public.project_products (project_id, sku)
  where sku is not null;

alter table public.shop_orders
  add column if not exists order_number text,
  add column if not exists product_upc text,
  add column if not exists product_sku text;

-- 046_shop_cart_order_items.sql
create table if not exists public.shop_order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.shop_orders(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  product_id uuid references public.project_products(id) on delete set null,
  product_name text not null check (char_length(trim(product_name)) between 1 and 120),
  product_upc text,
  product_sku text,
  price_label text not null default '' check (char_length(price_label) <= 60),
  price_xof integer check (price_xof is null or price_xof >= 0),
  quantity integer not null default 1 check (quantity between 1 and 20),
  line_amount_xof integer check (line_amount_xof is null or line_amount_xof >= 0),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists shop_order_items_order_idx
  on public.shop_order_items (order_id, sort_order);

create index if not exists shop_order_items_project_idx
  on public.shop_order_items (project_id);

alter table public.shop_order_items enable row level security;

drop policy if exists "Owners read shop_order_items" on public.shop_order_items;
create policy "Owners read shop_order_items"
  on public.shop_order_items for select
  using (
    exists (
      select 1 from public.projects p
      where p.id = shop_order_items.project_id and p.owner_id = auth.uid()
    )
  );

-- Abandoned / in-progress carts (email optional until checkout).
create table if not exists public.shop_cart_drafts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  subdomain text not null,
  session_key text not null,
  customer_email text,
  customer_name text,
  customer_phone text,
  items jsonb not null default '[]'::jsonb,
  discount_code text,
  status text not null default 'open'
    check (status in ('open', 'recovered', 'converted', 'expired')),
  last_seen_at timestamptz not null default now(),
  converted_order_id uuid references public.shop_orders(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, session_key)
);

create index if not exists shop_cart_drafts_project_status_idx
  on public.shop_cart_drafts (project_id, status, last_seen_at desc);

alter table public.shop_cart_drafts enable row level security;

drop policy if exists "Owners read shop_cart_drafts" on public.shop_cart_drafts;
create policy "Owners read shop_cart_drafts"
  on public.shop_cart_drafts for select
  using (
    exists (
      select 1 from public.projects p
      where p.id = shop_cart_drafts.project_id and p.owner_id = auth.uid()
    )
  );

drop policy if exists "Owners update shop_cart_drafts" on public.shop_cart_drafts;
create policy "Owners update shop_cart_drafts"
  on public.shop_cart_drafts for update
  using (
    exists (
      select 1 from public.projects p
      where p.id = shop_cart_drafts.project_id and p.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.projects p
      where p.id = shop_cart_drafts.project_id and p.owner_id = auth.uid()
    )
  );

drop trigger if exists shop_cart_drafts_set_updated_at on public.shop_cart_drafts;
create trigger shop_cart_drafts_set_updated_at
  before update on public.shop_cart_drafts
  for each row execute function public.set_updated_at();

-- project_product_variants (from 064_creation_stack_slices.sql's "C4:
-- product variants" section only — see header note above for what's
-- deliberately deferred from the rest of that file).
create table if not exists public.project_product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.project_products(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 120),
  option1 text not null default '' check (char_length(option1) <= 60),
  option2 text not null default '' check (char_length(option2) <= 60),
  option3 text not null default '' check (char_length(option3) <= 60),
  price_label text not null default '' check (char_length(price_label) <= 60),
  price_xof integer check (price_xof is null or price_xof >= 0),
  sku text check (sku is null or char_length(sku) <= 40),
  image_url text not null default '' check (char_length(image_url) <= 500),
  stock_qty integer check (stock_qty is null or (stock_qty >= 0 and stock_qty <= 1000000)),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists project_product_variants_product_idx
  on public.project_product_variants (product_id, sort_order);
create index if not exists project_product_variants_project_idx
  on public.project_product_variants (project_id);

alter table public.project_product_variants enable row level security;

drop policy if exists "Owners manage project_product_variants" on public.project_product_variants;
create policy "Owners manage project_product_variants"
  on public.project_product_variants for all
  using (
    exists (
      select 1 from public.projects p
      where p.id = project_product_variants.project_id and p.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.projects p
      where p.id = project_product_variants.project_id and p.owner_id = auth.uid()
    )
  );

drop trigger if exists project_product_variants_set_updated_at on public.project_product_variants;
create trigger project_product_variants_set_updated_at
  before update on public.project_product_variants
  for each row execute function public.set_updated_at();

alter table public.project_products
  add column if not exists has_variants boolean not null default false;

alter table public.shop_order_items
  add column if not exists variant_id uuid references public.project_product_variants(id) on delete set null,
  add column if not exists variant_name text;
