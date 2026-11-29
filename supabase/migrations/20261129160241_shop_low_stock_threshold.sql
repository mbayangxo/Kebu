alter table public.project_products
  add column low_stock_threshold integer not null default 5
  check (low_stock_threshold between 0 and 1000000);

create view public.shop_low_stock_products
with (security_invoker = true) as
select id, project_id
from public.project_products
where is_active and track_stock
  and coalesce(stock_qty, 0) <= low_stock_threshold;

revoke all on public.shop_low_stock_products from public, anon;
grant select on public.shop_low_stock_products to authenticated, service_role;
