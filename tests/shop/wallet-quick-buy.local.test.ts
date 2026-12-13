import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {it,expect} from "vitest";
import {setupCartDatabase,project,attempt,first,second} from "./cart-database-fixture";

const sql=(path:string)=>readFileSync("supabase/"+path+".sql","utf8");
it("rolls back the entire wallet cart on settlement failure and replays the paid receipt once",async()=>{
  const {PGlite}=await import(pathToFileURL(resolve(process.env.KEBU_LOCAL_PGLITE_ROOT ?? "node_modules/@electric-sql/pglite","dist/index.js")).href);
  const db=new PGlite();
  try {
    await setupCartDatabase(db);
    await db.exec(sql("migrations_archive/legacy/041_shop_payment_preference"));
    await db.exec(sql("migrations_archive/legacy/043_shop_joko_payment"));
    await db.exec(`
      create table auth.users(id uuid primary key);
      insert into auth.users values ('${second}');
      alter table shop_orders drop constraint shop_orders_channel_check,
        add constraint shop_orders_channel_check check (channel in ('whatsapp','demo','web','pos')),
        add customer_user_id uuid, add payment_provider text, add provider_payment_id text, add provider_reference text;
      create table shop_payment_ledger_events(project_id uuid,order_id uuid,rail text,event_type text,
        amount_xof integer,currency text,provider text,provider_reference text,meta jsonb,
        constraint forced_failure check (false));
      create function public.commit_shop_checkout(uuid) returns boolean language sql as 'select null::boolean';
    `);
    await db.exec(sql("migrations/20261129121000_joko_wallet"));
    const payment=sql("migrations/20261201000000_shop_stripe_payment_rail");
    await db.exec(payment.slice(payment.indexOf("create or replace function public.complete_shop_payment"),payment.indexOf("-- 3. Stripe")));
    await db.exec(sql("migrations/20261212010000_atomic_wallet_quick_buy"));
    await db.exec(`
      create table user_notifications(user_id uuid,project_id uuid,kind text,title text,body text,metadata jsonb);
      create table shop_payout_requests(project_id uuid,status text,amount_xof integer);
      create function public.shop_kebu_controlled_rails() returns text[] language sql as $$ select array['joko'] $$;
      create function public.shop_fulfillment_commission_total(uuid) returns bigint language sql as 'select 0::bigint';
      grant all on user_notifications,shop_payment_ledger_events to service_role;
    `);
    const balanceSql=sql("migrations/20261104040000_shop_refunds_and_fulfillment_outcomes");
    await db.exec(balanceSql.slice(balanceSql.indexOf("alter table public.shop_orders drop"),balanceSql.indexOf("-- Commercial rule")));
    await db.exec(balanceSql.slice(balanceSql.indexOf("create function public.shop_seller_balance"),balanceSql.indexOf("$$;",balanceSql.indexOf("create function public.shop_seller_balance"))+3));
    await db.exec(sql("migrations/20261213010000_wallet_settlement_refunds"));
    const order={project_id:project,customer_user_id:second,product_id:first,product_name:"Test",quantity:1,customer_name:"Buyer",
      customer_phone:"00000000",channel:"web",payment_preference:"joko",amount_xof:100,status:"pending",order_number:"W-1"};
    const lines=[{product_id:first,quantity:1,product_name:"Test",price_label:"100 XOF",line_amount_xof:100,sort_order:0}];
    const buy=(hash="a".repeat(64))=>db.query("select buy_shop_cart_with_wallet($1,$2,$3,$4,2.5) as r",[attempt,hash,JSON.stringify(order),JSON.stringify(lines)]);
    const state=async()=> (await db.query(`select (select count(*)::int from shop_orders) orders,
      (select count(*)::int from joko_wallet_ledger) debits,(select count(*)::int from shop_payment_ledger_events) payments,
      (select stock_qty from project_products where id='${first}') stock,(select balance_cauris::float from joko_wallets) balance`)).rows[0];
    await db.exec("set role authenticated");
    await expect(buy()).rejects.toThrow(/permission denied/);
    await db.exec("set role service_role");
    await expect(buy()).rejects.toThrow(/Insufficient wallet balance/);
    await db.exec(`insert into joko_wallets(owner_id,balance_cauris) values ('${second}',2.50)`);
    await expect(buy()).rejects.toThrow(/forced_failure/);
    await db.exec("reset role");
    expect(await state()).toEqual({stock:5,balance:2.5,orders:0,debits:0,payments:0});
    await db.exec("alter table shop_payment_ledger_events drop constraint forced_failure; set role service_role");
    const paid=(await buy()).rows[0].r;
    expect(paid).toMatchObject({replayed:false,paid_cauris:2.5,balance_cauris:0});
    expect((await buy()).rows[0].r).toMatchObject({id:paid.id,replayed:true,paid_cauris:2.5});
    await expect(buy("b".repeat(64))).rejects.toThrow(/Checkout details changed/);
    expect((await db.query("select shop_wallet_receipt($1,$2,$3) as r",[attempt,first,"a".repeat(64)])).rows[0].r).toBeNull();
    await db.exec("reset role");
    expect(await state()).toEqual({stock:4,balance:0,orders:1,debits:1,payments:1});
    const balance=async()=>Number((await db.query("select available_xof from shop_seller_balance($1)",[project])).rows[0].available_xof);
    expect(await balance()).toBe(100);
    await db.exec("set role service_role");
    const refund=async (key:string,amount:number)=>(await db.query("select refund_shop_wallet($1,$2,$3,'return') r",[paid.id,key,amount])).rows[0].r;
    await expect(db.query("insert into shop_payment_ledger_events(order_id,event_type,amount_xof) values ($1,'refunded',100)",[paid.id])).rejects.toThrow(/Use JOKKO/);
    expect(await refund(first,33)).toMatchObject({credited_cauris:0.83,remaining_xof:67});
    expect(await balance()).toBe(67);
    await expect(refund(first,34)).rejects.toThrow(/Conflicting/);
    await expect(refund(second,68)).rejects.toThrow(/exceeds/);
    expect(await refund(second,67)).toMatchObject({credited_cauris:1.67,remaining_xof:0});
    expect(await refund(second,67)).toMatchObject({replayed:true});
    expect(await balance()).toBe(0);
    expect((await db.query("select count(*)::int n from user_notifications")).rows[0].n).toBe(2);
    expect((await db.query("select payment_status from shop_orders")).rows[0].payment_status).toBe("refunded");
    expect((await state()).balance).toBe(2.5);
  } finally { await db.close(); }
},30000);
