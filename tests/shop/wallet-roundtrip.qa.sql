-- Explicit isolated QA only, in one transaction. No provider calls or persistent funds.
begin;
set local statement_timeout='8s';
do $qa$
declare b uuid:=gen_random_uuid(); s uuid:=gen_random_uuid(); proj uuid:=gen_random_uuid(); prod uuid:=gen_random_uuid();
attempt uuid:=gen_random_uuid(); idem uuid:=gen_random_uuid(); ord jsonb; items jsonb; paid jsonb; retry jsonb; partial jsonb; final jsonb; oid_shop uuid;
begin
insert into auth.users(id,email,raw_user_meta_data,raw_app_meta_data) values (b,b::text||'@example.invalid','{}','{}'),(s,s::text||'@example.invalid','{}','{}');
insert into public.projects(id,owner_id,title) values(proj,s,'QA rollback only');
insert into public.project_products(id,project_id,name,is_active,price_xof,track_stock,stock_qty) values(prod,proj,'QA item',true,100,true,1);
set local role service_role;
perform public.joko_wallet_apply_ledger(b,2.50,'qa_fixture',null,attempt::text);
ord:=jsonb_build_object('project_id',proj,'customer_user_id',b,'product_id',prod,'product_name','QA item','quantity',1,'customer_name','QA buyer','customer_phone','000000000','channel','web','payment_preference','joko','amount_xof',100,'status','pending','order_number','QA-'||left(attempt::text,8));
items:=jsonb_build_array(jsonb_build_object('product_id',prod,'quantity',1,'product_name','QA item','price_label','100 XOF','line_amount_xof',100,'sort_order',0));
paid:=public.buy_shop_cart_with_wallet(attempt,repeat('a',64),ord,items,2.50);
oid_shop:=(paid->>'id')::uuid;
retry:=public.buy_shop_cart_with_wallet(attempt,repeat('a',64),ord,items,2.50);
if retry->>'id' is distinct from paid->>'id' or retry->>'replayed' is distinct from 'true' or (select available_xof from public.shop_seller_balance(proj)) is distinct from 100 then raise exception 'purchase failed'; end if;
partial:=public.refund_shop_wallet(oid_shop,idem,33,'QA test');
if (select available_xof from public.shop_seller_balance(proj)) is distinct from 67 then raise exception 'partial mismatch'; end if;
retry:=public.refund_shop_wallet(oid_shop,idem,33,'QA test');
final:=public.refund_shop_wallet(oid_shop,gen_random_uuid(),67,'QA test');
if retry->>'replayed' is distinct from 'true' or (select available_xof from public.shop_seller_balance(proj)) is distinct from 0 or (select balance_cauris from public.joko_wallets where owner_id=b) is distinct from 2.50 or (select count(*) from public.user_notifications where user_id=b and kind='wallet_refund')<>2 or (select payment_status from public.shop_orders where id=oid_shop) is distinct from 'refunded' then raise exception 'refund mismatch'; end if;
end $qa$;
select 'passed purchase, replay, partial, duplicate, final, notifications and reconciliation' as result;
rollback;
