/**
 * Real-SQL verification of 20261125133901_shop_local_delivery_tracking.sql — applies the actual
 * migration file verbatim (readFileSync, not reimplemented) against a minimal fixture reproducing
 * the relevant columns of the live `shop_orders` table (supabase/migrations_archive/legacy/039_shop_orders.sql),
 * and confirms the added check constraint actually enforces "both set to a known step, or both null".
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
type Db = { exec: (sql: string) => Promise<unknown>; query: <T = Record<string, unknown>>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }>; close: () => Promise<void> };

async function openDb(): Promise<Db> {
  const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
  const db: Db = new PGlite();
  await db.exec(`
    create table public.shop_orders (
      id uuid primary key default gen_random_uuid(),
      status text not null default 'pending' check (status in ('pending', 'contacted', 'fulfilled', 'cancelled')),
      fulfilled_at timestamptz
    );
  `);
  await db.exec(readFileSync(resolve("supabase/migrations/20261125133901_shop_local_delivery_tracking.sql"), "utf8"));
  return db;
}

describe.skipIf(!root)("shop_local_delivery_tracking migration (real PGlite)", () => {
  it("allows both columns null (no delivery tracking started)", async () => {
    const db = await openDb();
    try {
      await expect(db.query(`insert into public.shop_orders (status) values ('pending') returning id`)).resolves.toBeTruthy();
    } finally {
      await db.close();
    }
  });

  it("allows a known step with its timestamp set", async () => {
    const db = await openDb();
    try {
      await expect(db.query(
        `insert into public.shop_orders (status, delivery_status, delivery_updated_at) values ('pending', 'packed', now()) returning id`,
      )).resolves.toBeTruthy();
    } finally {
      await db.close();
    }
  });

  it("rejects an unknown delivery step", async () => {
    const db = await openDb();
    try {
      await expect(db.query(
        `insert into public.shop_orders (status, delivery_status, delivery_updated_at) values ('pending', 'teleported', now())`,
      )).rejects.toThrow();
    } finally {
      await db.close();
    }
  });

  it("rejects a delivery_status set without its timestamp, and vice versa", async () => {
    const db = await openDb();
    try {
      await expect(db.query(
        `insert into public.shop_orders (status, delivery_status) values ('pending', 'packed')`,
      )).rejects.toThrow();
      await expect(db.query(
        `insert into public.shop_orders (status, delivery_updated_at) values ('pending', now())`,
      )).rejects.toThrow();
    } finally {
      await db.close();
    }
  });
});
