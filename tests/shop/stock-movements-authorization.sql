-- Run in Kebu QA. The fixture and movements are rolled back.
begin;
do $setup$
declare
  owner_id uuid := gen_random_uuid();
  project_id uuid := gen_random_uuid();
  product_id uuid := gen_random_uuid();
begin
  insert into auth.users (id, aud, role) values (owner_id, 'authenticated', 'authenticated');
  insert into public.projects (id, owner_id, title, project_type)
  values (project_id, owner_id, 'QA Stock History', 'store');
  insert into public.project_products (id, project_id, name, track_stock, stock_qty)
  values (product_id, project_id, 'QA Stock Item', true, 10);
  perform set_config('kebu_qa.owner', owner_id::text, true);
  perform set_config('kebu_qa.product', product_id::text, true);
end;
$setup$;

set local role authenticated;
select set_config('request.jwt.claim.sub', current_setting('kebu_qa.owner'), true);

do $verify$
declare
  item uuid := current_setting('kebu_qa.product')::uuid;
begin
  update public.project_products set stock_qty=4 where id=item;
  update public.project_products set stock_qty=4 where id=item;
  if (select count(*) from public.shop_stock_movements where product_id=item) <> 2 then
    raise exception 'initial stock and distinct adjustment were not recorded exactly once';
  end if;
  if not exists (
    select 1 from public.shop_stock_movements
    where product_id=item and previous_quantity=10 and current_quantity=4
      and previous_tracking and current_tracking
  ) then
    raise exception 'stock adjustment values were inaccurate';
  end if;
  update public.project_products set track_stock=false, stock_qty=null where id=item;
  if not exists (
    select 1 from public.shop_stock_movements
    where product_id=item and previous_tracking and not current_tracking and current_quantity is null
  ) then
    raise exception 'turning off tracking was not recorded';
  end if;
  if has_table_privilege('authenticated','public.shop_stock_movements','INSERT')
      or has_table_privilege('authenticated','public.shop_stock_movements','UPDATE')
      or has_table_privilege('anon','public.shop_stock_movements','SELECT')
  then
    raise exception 'stock movement grants are too broad';
  end if;
  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  if exists (select 1 from public.shop_stock_movements where product_id=item) then
    raise exception 'stock movements were visible across tenants';
  end if;
end;
$verify$;
rollback;
