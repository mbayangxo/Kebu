-- Promotes supabase/migrations_archive/legacy/{087_shop_expenses,
-- 088_shop_purchase_orders,089_shop_companies,090_shop_review_requests}.sql
-- into the canonical, executable migration set. All four were never
-- promoted before this; confirmed by a real from-scratch replay against a
-- local Supabase CLI stack, which fails at
-- 20260920034500_track_b_acceptance_hardening.sql — whose own header
-- comment ("applied after legacy 087-101 reconciliation") already names
-- this exact range — with "relation public.shop_expenses does not exist"
-- and the same for each of the other three in turn, once the previous is
-- fixed.
--
-- Deliberately NOT promoted here, from that same 087-101 range: 091-096
-- (template seeds, quiz/stats section types, product badge fields — an
-- unrelated content/template concern) and 098-101 (digital downloads,
-- cart-abandonment cron, pg_cron email scheduler, the broader security-
-- remediation migration) — 097 (email_automation_flows) is already
-- superseded by the earlier
-- 20260919101815_promote_email_automation_flows.sql promotion. None of
-- 091-096/098-101 is needed by anything in the canonical chain up to this
-- point; promoting them is a separate, later concern if and when
-- something canonical actually requires one of them.
--
-- Content below is each legacy file verbatim, in order.

-- 087_shop_expenses: merchant expense tracking per project
create table if not exists public.shop_expenses (
  id           uuid primary key default gen_random_uuid(),
  project_id   uuid not null references public.projects(id) on delete cascade,
  description  text not null,
  category     text not null default 'other',
  amount_xof   numeric(12,2) not null default 0,
  currency     text not null default 'XOF',
  date         date not null default current_date,
  note         text,
  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index if not exists shop_expenses_project_id_idx on public.shop_expenses(project_id);
create index if not exists shop_expenses_date_idx       on public.shop_expenses(project_id, date desc);

alter table public.shop_expenses enable row level security;

drop policy if exists "Owners manage shop_expenses" on public.shop_expenses;
create policy "Owners manage shop_expenses"
  on public.shop_expenses for all
  using (
    exists (
      select 1 from public.projects p
      where p.id = shop_expenses.project_id and p.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.projects p
      where p.id = shop_expenses.project_id and p.owner_id = auth.uid()
    )
  );

-- 088_shop_purchase_orders: purchase orders from merchant to suppliers
create table if not exists public.shop_purchase_orders (
  id              uuid primary key default gen_random_uuid(),
  project_id      uuid not null references public.projects(id) on delete cascade,
  po_number       text not null,
  supplier_name   text not null,
  supplier_phone  text,
  supplier_email  text,
  status          text not null default 'draft'
                    check (status in ('draft','ordered','partial','received','cancelled')),
  currency        text not null default 'XOF',
  subtotal_xof    numeric(12,2) not null default 0,
  shipping_xof    numeric(12,2) not null default 0,
  total_xof       numeric(12,2) generated always as (subtotal_xof + shipping_xof) stored,
  note            text,
  expected_at     date,
  received_at     date,
  created_by      uuid references auth.users(id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table if not exists public.shop_purchase_order_items (
  id                  uuid primary key default gen_random_uuid(),
  purchase_order_id   uuid not null references public.shop_purchase_orders(id) on delete cascade,
  product_name        text not null,
  sku                 text,
  qty_ordered         integer not null default 0,
  qty_received        integer not null default 0,
  unit_cost_xof       numeric(12,2) not null default 0,
  line_total_xof      numeric(12,2) generated always as (qty_ordered * unit_cost_xof) stored,
  created_at          timestamptz not null default now()
);

create index if not exists shop_pos_project_idx  on public.shop_purchase_orders(project_id);
create index if not exists shop_pos_status_idx   on public.shop_purchase_orders(project_id, status);
create index if not exists shop_po_items_po_idx  on public.shop_purchase_order_items(purchase_order_id);

alter table public.shop_purchase_orders enable row level security;
alter table public.shop_purchase_order_items enable row level security;

drop policy if exists "Owners manage shop_purchase_orders" on public.shop_purchase_orders;
create policy "Owners manage shop_purchase_orders"
  on public.shop_purchase_orders for all
  using (
    exists (
      select 1 from public.projects p
      where p.id = shop_purchase_orders.project_id and p.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.projects p
      where p.id = shop_purchase_orders.project_id and p.owner_id = auth.uid()
    )
  );

drop policy if exists "Owners manage shop_purchase_order_items" on public.shop_purchase_order_items;
create policy "Owners manage shop_purchase_order_items"
  on public.shop_purchase_order_items for all
  using (
    exists (
      select 1 from public.shop_purchase_orders po
      join public.projects p on p.id = po.project_id
      where po.id = shop_purchase_order_items.purchase_order_id
        and p.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.shop_purchase_orders po
      join public.projects p on p.id = po.project_id
      where po.id = shop_purchase_order_items.purchase_order_id
        and p.owner_id = auth.uid()
    )
  );

-- 089_shop_companies: B2B company accounts linked to a shop project
create table if not exists public.shop_companies (
  id               uuid primary key default gen_random_uuid(),
  project_id       uuid not null references public.projects(id) on delete cascade,
  name             text not null,
  industry         text,
  country          text,
  city             text,
  phone            text,
  email            text,
  website          text,
  tax_id           text,
  credit_limit_xof numeric(14,2) not null default 0,
  payment_terms    text default 'immediate'
                     check (payment_terms in ('immediate','net7','net14','net30','net60')),
  note             text,
  created_by       uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- link orders to companies (optional)
alter table public.shop_orders
  add column if not exists company_id uuid references public.shop_companies(id) on delete set null;

create index if not exists shop_companies_project_idx on public.shop_companies(project_id);
create index if not exists shop_companies_name_idx    on public.shop_companies(project_id, name);
create index if not exists shop_orders_company_idx    on public.shop_orders(company_id) where company_id is not null;

alter table public.shop_companies enable row level security;

drop policy if exists "Owners manage shop_companies" on public.shop_companies;
create policy "Owners manage shop_companies"
  on public.shop_companies for all
  using (
    exists (
      select 1 from public.projects p
      where p.id = shop_companies.project_id and p.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.projects p
      where p.id = shop_companies.project_id and p.owner_id = auth.uid()
    )
  );

-- 090_shop_review_requests: post-purchase review request log per shop order
create table if not exists public.shop_review_requests (
  id               uuid primary key default gen_random_uuid(),
  project_id       uuid not null references public.projects(id) on delete cascade,
  order_id         uuid not null references public.shop_orders(id) on delete cascade,
  customer_name    text,
  customer_phone   text,
  customer_email   text,
  channel          text not null default 'whatsapp'
                     check (channel in ('whatsapp','email','both')),
  discount_code    text,
  discount_percent numeric(5,2),
  status           text not null default 'sent'
                     check (status in ('sent','opened','reviewed','bounced')),
  note             text,
  sent_at          timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists shop_review_requests_project_idx on public.shop_review_requests(project_id);
create index if not exists shop_review_requests_order_idx   on public.shop_review_requests(order_id);
create index if not exists shop_review_requests_sent_idx    on public.shop_review_requests(project_id, sent_at desc);

alter table public.shop_review_requests enable row level security;

drop policy if exists "Owners manage shop_review_requests" on public.shop_review_requests;
create policy "Owners manage shop_review_requests"
  on public.shop_review_requests for all
  using (
    exists (
      select 1 from public.projects p
      where p.id = shop_review_requests.project_id and p.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.projects p
      where p.id = shop_review_requests.project_id and p.owner_id = auth.uid()
    )
  );
