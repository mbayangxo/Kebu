create table shop_internal.stock_adjustment_receipts (
  product_id uuid not null references public.project_products(id) on delete cascade,
  request_id uuid not null,
  delta integer not null,
  primary key (product_id, request_id)
);

revoke all on shop_internal.stock_adjustment_receipts from public, anon, authenticated;

create function shop_internal.apply_stock_adjustment(
  p_project_id uuid, p_product_id uuid, p_delta integer, p_request_id uuid
) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  item record;
  applied_delta integer;
  next_quantity bigint;
begin
  if p_delta is null or p_delta = 0 or p_delta not between -1000000 and 1000000
      or p_request_id is null then
    raise sqlstate 'PT400' using message = 'Enter a nonzero whole number of units.';
  end if;

  select product.stock_qty, product.track_stock into item
  from public.project_products product
  join public.projects project on project.id = product.project_id
  where product.id = p_product_id and project.id = p_project_id
    and (
      project.owner_id = actor
      or exists (
        select 1 from public.business_members member
        where member.business_id = project.business_id and member.user_id = actor
          and member.status = 'active' and member.role in ('founder', 'administrator')
      )
    )
  for no key update of product;
  if not found then
    raise sqlstate 'PT404' using message = 'Product not found.';
  end if;

  select receipt.delta into applied_delta
  from shop_internal.stock_adjustment_receipts receipt
  where receipt.product_id = p_product_id and receipt.request_id = p_request_id;

  if found then
    if applied_delta <> p_delta then
      raise sqlstate 'PT409' using message = 'This adjustment request was already used.';
    end if;
    return item.stock_qty;
  end if;

  if not item.track_stock or item.stock_qty is null then
    raise sqlstate 'PT409' using message = 'Enable stock tracking before adjusting this product.';
  end if;
  next_quantity := item.stock_qty::bigint + p_delta;
  if next_quantity not between 0 and 1000000 then
    raise sqlstate 'PT409' using message = 'The adjusted stock must be between 0 and 1,000,000 units.';
  end if;

  update public.project_products set stock_qty = next_quantity::integer where id = p_product_id;
  insert into shop_internal.stock_adjustment_receipts (product_id, request_id, delta)
  values (p_product_id, p_request_id, p_delta);
  return next_quantity::integer;
end;
$$;

grant usage on schema shop_internal to authenticated;
revoke all on function shop_internal.apply_stock_adjustment(uuid, uuid, integer, uuid) from public, anon, authenticated;
grant execute on function shop_internal.apply_stock_adjustment(uuid, uuid, integer, uuid) to authenticated;

create function public.adjust_shop_stock(p_project_id uuid, p_product_id uuid, p_delta integer, p_request_id uuid)
returns integer
language sql
security invoker
set search_path = ''
as $$
  select shop_internal.apply_stock_adjustment(p_project_id, p_product_id, p_delta, p_request_id);
$$;

revoke all on function public.adjust_shop_stock(uuid, uuid, integer, uuid) from public, anon, authenticated;
grant execute on function public.adjust_shop_stock(uuid, uuid, integer, uuid) to authenticated;
