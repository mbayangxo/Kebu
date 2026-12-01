import { readFileSync } from "node:fs";
import { setupCartDatabase, project as shopProject } from "../shop/cart-database-fixture";

const sql = (path: string) => readFileSync(path, "utf8");

export const business = "00000000-0000-4000-9000-000000000001";
export const founder = "00000000-0000-4000-9000-000000000002";
export const employeeNoAccess = "00000000-0000-4000-9000-000000000003";
export const employeeWithAccess = "00000000-0000-4000-9000-000000000004";
export { shopProject as project };

/**
 * Builds on the real shop cart fixture (same shop_orders/shop_cart_order_attempts/
 * create_shop_cart_atomic a web checkout uses) and adds the real businesses /
 * business_members / auth.users rows plus this change's two POS migrations.
 */
export async function setupPosDatabase(db: { exec: (sql: string) => Promise<unknown> }) {
  await setupCartDatabase(db);
  await db.exec(`
    -- cart-database-fixture.ts's auth.uid() is a hardcoded null (fine for
    -- the cart-atomic tests, which never check auth.uid()); POS authorization
    -- genuinely depends on it, so replace it with a settable one, the same
    -- shape scripts/verify-liguey-local-ui.mjs uses.
    create or replace function auth.uid() returns uuid language sql stable
      as $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;

    create table auth.users(id uuid primary key, email text);
    insert into auth.users(id, email) values
      ('${founder}', 'founder@example.test'),
      ('${employeeNoAccess}', 'noaccess@example.test'),
      ('${employeeWithAccess}', 'cashier@example.test');

    create table public.businesses(id uuid primary key, legal_name text not null default 'Fixture Business');
    insert into public.businesses(id) values ('${business}');

    create table public.business_members(
      business_id uuid not null references public.businesses(id),
      user_id uuid not null references auth.users(id),
      role text not null check (role in ('founder','cofounder','beneficial_owner','director','administrator','finance_manager','store_manager','developer','designer','employee','accountant','legal_representative','viewer')),
      status text not null default 'active' check (status in ('pending','active','removed')),
      primary key (business_id, user_id)
    );
    insert into public.business_members(business_id, user_id, role) values
      ('${business}', '${founder}', 'founder'),
      ('${business}', '${employeeNoAccess}', 'employee'),
      ('${business}', '${employeeWithAccess}', 'employee');

    alter table public.projects add column business_id uuid references public.businesses(id);
    update public.projects set business_id = '${business}' where id = '${shopProject}';

    -- cart-database-fixture.ts's project_products stub is minimal (just
    -- enough for create_shop_cart_atomic's own stock-locking); pos_catalog
    -- also selects name/price_label/price_xof/upc/sku, so add those for real.
    alter table public.project_products
      add column name text not null default 'Fixture product',
      add column price_label text not null default '',
      add column price_xof integer,
      add column upc text,
      add column sku text;
    alter table public.project_product_variants
      add column name text not null default '',
      add column option1 text not null default '',
      add column option2 text not null default '',
      add column option3 text not null default '',
      add column price_label text not null default '',
      add column price_xof integer,
      add column sku text;

    grant select, insert, update on public.businesses, public.business_members to authenticated, service_role;
    -- Real Supabase grants the authenticated role a baseline SELECT on
    -- public tables by default (RLS is the real restriction layer) — this
    -- fixture only grants cart-database-fixture.ts's narrower needs, so add
    -- it back for the tables the POS RLS policies below check directly (not
    -- through a security-definer function).
    grant select on public.projects, public.project_products to authenticated;

    -- shop_orders columns from migrations_archive/legacy/{041,043,051} that
    -- cart-database-fixture.ts's baseline does not include but POS
    -- completion needs (payment_preference/status/provider/reference/
    -- amount/JOKO columns).
    alter table public.shop_orders
      add column payment_preference text not null default 'whatsapp',
      add column payment_status text check (payment_status is null or payment_status in ('unpaid','awaiting_payment','paid','failed','refunded')),
      add column payment_provider text,
      add column provider_reference text,
      add column provider_payment_id text,
      add column joko_reference text,
      add column joko_payment_id text,
      add column amount_xof integer;

    -- Real Supabase projects set this once at the platform level, so a
    -- migration's own CREATE TABLE never needs to grant service_role itself
    -- (see e.g. the real retail_devices migration on
    -- yanmay/food-intelligence-retail, which never grants service_role
    -- either). Apply it before this change's own migrations run below, so
    -- pos_devices/pos_staff_assignments inherit it the same way.
    alter default privileges in schema public grant all on tables to service_role;
  `);
  await db.exec(sql("supabase/migrations/20261129130100_kebu_pos_devices_and_staff.sql"));
  await db.exec(sql("supabase/migrations/20261129130200_kebu_pos_catalog_and_checkout.sql"));
}
