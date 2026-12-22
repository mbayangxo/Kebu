-- Digital ordering (shops + restaurants): menu categorization and a
-- sold-out toggle that is independent of is_active.
--
-- is_active already controls whether a product exists on the storefront at
-- all (removing it entirely); it is too strong for "sold out today" — a
-- restaurant that runs out of a dish wants it still listed, visibly marked
-- unavailable, not silently disappeared from the menu. is_available is that
-- second, narrower on/off switch. Defaults true so every existing product
-- (and every new one that never touches this field) is unaffected.
--
-- category is a free-text grouping label (e.g. "Starters", "Mains",
-- "Drinks") reused by both a restaurant's menu and a general shop's catalog
-- — no separate "menu_categories" table, since Kebu's product catalog
-- (project_products) is already shared infrastructure for both (see
-- lib/shop/cart-order.ts, lib/create/sync-catalog-to-sections.ts).
alter table public.project_products
  add column if not exists category text not null default '',
  add column if not exists is_available boolean not null default true;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'project_products_category_len'
  ) then
    alter table public.project_products
      add constraint project_products_category_len check (char_length(category) <= 60);
  end if;
end $$;

notify pgrst, 'reload schema';
