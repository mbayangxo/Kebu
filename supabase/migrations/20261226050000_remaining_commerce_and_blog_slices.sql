-- Restores the real schema originally authored in the archived
-- supabase/migrations_archive/legacy/066_remaining_slices.sql. That file was renamed into the
-- archive (not deleted — git history confirms a 100% content-identical rename) by the
-- "chore: reconcile Supabase migration history" cleanup, which moved every pre-timestamp
-- numbered migration out of the executable directory in favor of a canonical, forward-only
-- timestamped ledger reconciled against the live hosted project's actual applied history. That
-- reconciliation never re-authored this file's functional content as a canonical migration, so
-- project_blog_posts, shop_gift_cards, product_reviews and shop_subscriptions were never
-- created anywhere forward of it — on a fresh local stack, and (per
-- supabase/MIGRATION_HISTORY.md's live ledger, which has no entry for any of these four
-- tables) very likely on the live hosted project either. Four real API routes
-- (app/api/projects/[id]/{blog-posts,gift-cards,subscriptions,reviews}) have carried a
-- defensive "Apply migration 066_remaining_slices.sql" error path ever since, which is the
-- actual observed symptom this migration fixes.
--
-- This is NOT a byte-for-byte replay of the archived file — two of its statements are now
-- stale and have already been superseded by later, more complete work, and replaying them
-- verbatim would be a real regression rather than a restoration:
--
-- 1. The archived file rewrites project_sections_section_type_check down to a 2026-09-era
--    list of section types. The live constraint today (see the newer per-section-type
--    migrations under supabase/migrations/) already allows a strictly larger set — including
--    'blog-list', which is all the Builder side of this feature ever needed from that
--    constraint — plus many section types ('quiz', 'stats', 'crt-screen', 'direction-grid',
--    'editorial-cover', …) introduced since 2026-09 that the archived constraint does not
--    list. Re-applying it here would silently break every one of those newer section types.
--    Left untouched; nothing in this migration needs it changed.
--
-- 2. The archived file's shop_orders.payment_status_check rewrite is now redundant: the
--    live constraint already allows 'refunded' (added independently by later work) and in a
--    slightly different, already-correct form (payment_status IS NULL OR payment_status =
--    ANY (...)). Re-dropping and re-adding it here would add nothing and risks a transient
--    window with no constraint at all. Skipped; only the two genuinely-missing columns
--    (refunded_at, refund_note) are added below.
--
-- 3. The archived file's final `insert into builder_schema_meta (...) values
--    ('website_builder_version', '66')` belonged to the old numbered-migration bootstrap
--    system, which the 2026-09 reconciliation retired in favor of this timestamped ledger.
--    Writing a now-meaningless version marker here would misrepresent the migration state.
--    Skipped.
--
-- Every create/alter below is defensively idempotent (if not exists / if exists), matching
-- this repository's existing migration style, so this is safe to apply even if some future
-- migration independently created a subset of this schema first.

-- ── W15: Blog posts ─────────────────────────────────────────────────────────

create table if not exists public.project_blog_posts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  slug text not null check (char_length(trim(slug)) between 1 and 80),
  title text not null check (char_length(trim(title)) between 1 and 200),
  excerpt text not null default '' check (char_length(excerpt) <= 500),
  body text not null default '' check (char_length(body) <= 50000),
  cover_url text not null default '' check (char_length(cover_url) <= 500),
  author_name text not null default '' check (char_length(author_name) <= 80),
  status text not null default 'draft' check (status in ('draft', 'published')),
  published_at timestamptz,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, slug)
);

create index if not exists project_blog_posts_project_idx
  on public.project_blog_posts (project_id, status, published_at desc nulls last);

alter table public.project_blog_posts enable row level security;

drop policy if exists "Owners manage project_blog_posts" on public.project_blog_posts;
create policy "Owners manage project_blog_posts"
  on public.project_blog_posts for all
  using (
    exists (
      select 1 from public.projects p
      where p.id = project_blog_posts.project_id and p.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.projects p
      where p.id = project_blog_posts.project_id and p.owner_id = auth.uid()
    )
  );

drop policy if exists "Public reads published blog posts" on public.project_blog_posts;
create policy "Public reads published blog posts"
  on public.project_blog_posts for select
  using (status = 'published');

drop trigger if exists project_blog_posts_set_updated_at on public.project_blog_posts;
create trigger project_blog_posts_set_updated_at
  before update on public.project_blog_posts
  for each row execute function public.set_updated_at();

-- ── Shop: refunds (only the two genuinely-missing columns; see note 2 above) ───────────────

alter table public.shop_orders
  add column if not exists refunded_at timestamptz,
  add column if not exists refund_note text;

-- ── C6: Gift cards ──────────────────────────────────────────────────────────

create table if not exists public.shop_gift_cards (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  code text not null check (char_length(trim(code)) between 6 and 32),
  initial_balance_xof integer not null check (initial_balance_xof > 0 and initial_balance_xof <= 100000000),
  balance_xof integer not null check (balance_xof >= 0),
  currency text not null default 'XOF',
  status text not null default 'active' check (status in ('active', 'depleted', 'disabled')),
  recipient_email text,
  note text not null default '' check (char_length(note) <= 200),
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, code)
);

create index if not exists shop_gift_cards_project_idx
  on public.shop_gift_cards (project_id, status);

alter table public.shop_gift_cards enable row level security;

drop policy if exists "Owners manage shop_gift_cards" on public.shop_gift_cards;
create policy "Owners manage shop_gift_cards"
  on public.shop_gift_cards for all
  using (
    exists (
      select 1 from public.projects p
      where p.id = shop_gift_cards.project_id and p.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.projects p
      where p.id = shop_gift_cards.project_id and p.owner_id = auth.uid()
    )
  );

drop trigger if exists shop_gift_cards_set_updated_at on public.shop_gift_cards;
create trigger shop_gift_cards_set_updated_at
  before update on public.shop_gift_cards
  for each row execute function public.set_updated_at();

alter table public.shop_orders
  add column if not exists gift_card_code text,
  add column if not exists gift_card_amount_xof integer check (gift_card_amount_xof is null or gift_card_amount_xof >= 0);

-- ── C7: Product reviews ─────────────────────────────────────────────────────

create table if not exists public.product_reviews (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  product_id uuid not null references public.project_products(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  title text not null default '' check (char_length(title) <= 120),
  body text not null default '' check (char_length(body) <= 2000),
  reviewer_name text not null check (char_length(trim(reviewer_name)) between 1 and 80),
  reviewer_email text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists product_reviews_product_idx
  on public.product_reviews (product_id, status, created_at desc);

alter table public.product_reviews enable row level security;

drop policy if exists "Owners manage product_reviews" on public.product_reviews;
create policy "Owners manage product_reviews"
  on public.product_reviews for all
  using (
    exists (
      select 1 from public.projects p
      where p.id = product_reviews.project_id and p.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.projects p
      where p.id = product_reviews.project_id and p.owner_id = auth.uid()
    )
  );

drop policy if exists "Public reads approved reviews" on public.product_reviews;
create policy "Public reads approved reviews"
  on public.product_reviews for select
  using (status = 'approved');

drop trigger if exists product_reviews_set_updated_at on public.product_reviews;
create trigger product_reviews_set_updated_at
  before update on public.product_reviews
  for each row execute function public.set_updated_at();

-- ── C8: Product subscriptions ───────────────────────────────────────────────

alter table public.project_products
  add column if not exists is_subscription boolean not null default false,
  add column if not exists subscription_interval text check (
    subscription_interval is null
    or subscription_interval in ('weekly', 'monthly', 'quarterly', 'yearly')
  );

create table if not exists public.shop_subscriptions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  product_id uuid not null references public.project_products(id) on delete cascade,
  customer_name text not null,
  customer_phone text not null,
  customer_email text,
  interval text not null check (interval in ('weekly', 'monthly', 'quarterly', 'yearly')),
  price_xof integer not null check (price_xof >= 0),
  status text not null default 'active' check (status in ('active', 'paused', 'cancelled')),
  next_billing_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists shop_subscriptions_project_idx
  on public.shop_subscriptions (project_id, status);

alter table public.shop_subscriptions enable row level security;

drop policy if exists "Owners manage shop_subscriptions" on public.shop_subscriptions;
create policy "Owners manage shop_subscriptions"
  on public.shop_subscriptions for all
  using (
    exists (
      select 1 from public.projects p
      where p.id = shop_subscriptions.project_id and p.owner_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.projects p
      where p.id = shop_subscriptions.project_id and p.owner_id = auth.uid()
    )
  );

drop trigger if exists shop_subscriptions_set_updated_at on public.shop_subscriptions;
create trigger shop_subscriptions_set_updated_at
  before update on public.shop_subscriptions
  for each row execute function public.set_updated_at();

notify pgrst, 'reload schema';
