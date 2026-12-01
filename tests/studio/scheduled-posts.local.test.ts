/**
 * Real-SQL verification of migration 20261130040000_studio_scheduled_posts.sql,
 * applied verbatim (not reimplemented) on top of a minimal real-shaped schema.
 * Covers: exactly-one-asset / allowed-platform constraints, RLS isolation between
 * owners, and the atomic claim_due_scheduled_posts() the cron route depends on
 * (never double-claims, never claims a not-yet-due post, service-role only).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
type Db = { exec: (sql: string) => Promise<unknown>; query: <T = Record<string, unknown>>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }>; close: () => Promise<void> };

const ownerA = "11111111-1111-4111-8111-111111111111";
const ownerB = "22222222-2222-4222-8222-222222222222";
const designA = "33333333-3333-4333-8333-333333333333";
const videoA = "44444444-4444-4444-8444-444444444444";

async function openDb(): Promise<Db> {
  const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
  const { pgcrypto } = await import(pathToFileURL(resolve(root!, "dist/contrib/pgcrypto.js")).href);
  const db: Db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(`
    create extension if not exists pgcrypto;
    create schema auth;
    create table auth.users(id uuid primary key, email text, created_at timestamptz default now());
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    do $$begin
      if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
      if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
      if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
    end$$;
    alter default privileges in schema public grant all on tables to authenticated,anon,service_role;
    alter default privileges in schema public grant all on routines to authenticated,anon,service_role;
    grant usage on schema public, auth to authenticated, anon, service_role;
    grant execute on all functions in schema auth to authenticated, anon, service_role;
    create or replace function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at = now(); return new; end$$;

    create table public.businesses(id uuid primary key default gen_random_uuid(), name text);
    create table public.business_members(id uuid primary key default gen_random_uuid(), business_id uuid, user_id uuid, status text, role text);

    -- Minimal real-shaped stand-ins (owner_id is all this migration's FKs/RLS need).
    create table public.create_designs(id uuid primary key default gen_random_uuid(), owner_id uuid not null, title text default '');
    create table public.studio_video_projects(id uuid primary key default gen_random_uuid(), owner_id uuid not null, title text default '');

    insert into auth.users(id) values ('${ownerA}'), ('${ownerB}');
    insert into public.create_designs(id, owner_id, title) values ('${designA}', '${ownerA}', 'Launch post');
    insert into public.studio_video_projects(id, owner_id, title) values ('${videoA}', '${ownerA}', 'Launch reel');
  `);
  await db.exec(readFileSync(resolve("supabase/migrations/20261130040000_studio_scheduled_posts.sql"), "utf8"));
  return db;
}

async function asUser(db: Db, userId: string, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; set request.jwt.claim.sub = '${userId}'; set role authenticated;`);
  return db.query(sql, params);
}

async function asService(db: Db, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; set role service_role;`);
  return db.query(sql, params);
}

const future = () => new Date(Date.now() + 3600_000).toISOString();
const past = () => new Date(Date.now() - 3600_000).toISOString();

describe.skipIf(!root)("Studio scheduled posts migration (real SQL)", () => {
  it("queues a real design for a future date with real caption and allowed platforms", async () => {
    const db = await openDb();
    try {
      const result = await asUser(
        db,
        ownerA,
        `insert into public.scheduled_posts (owner_id, studio_design_id, caption, platforms, scheduled_at, created_by)
         values ($1, $2, 'Launching tomorrow — 20% off', array['instagram','facebook'], $3, $1)
         returning id, status, platforms`,
        [ownerA, designA, future()],
      );
      expect(result.rows[0]!.status).toBe("scheduled");
      expect(result.rows[0]!.platforms).toEqual(["instagram", "facebook"]);
    } finally {
      await db.close();
    }
  });

  it("rejects a post with both a design and a video (exactly one asset)", async () => {
    const db = await openDb();
    try {
      await expect(
        asUser(
          db,
          ownerA,
          `insert into public.scheduled_posts (owner_id, studio_design_id, studio_video_project_id, caption, platforms, scheduled_at, created_by)
           values ($1, $2, $3, 'x', array['instagram'], $4, $1)`,
          [ownerA, designA, videoA, future()],
        ),
      ).rejects.toThrow();
    } finally {
      await db.close();
    }
  });

  it("rejects a post with neither a design nor a video", async () => {
    const db = await openDb();
    try {
      await expect(
        asUser(
          db,
          ownerA,
          `insert into public.scheduled_posts (owner_id, caption, platforms, scheduled_at, created_by)
           values ($1, 'x', array['instagram'], $2, $1)`,
          [ownerA, future()],
        ),
      ).rejects.toThrow();
    } finally {
      await db.close();
    }
  });

  it("rejects an unsupported platform instead of silently accepting it", async () => {
    const db = await openDb();
    try {
      await expect(
        asUser(
          db,
          ownerA,
          `insert into public.scheduled_posts (owner_id, studio_design_id, caption, platforms, scheduled_at, created_by)
           values ($1, $2, 'x', array['twitter'], $3, $1)`,
          [ownerA, designA, future()],
        ),
      ).rejects.toThrow();
    } finally {
      await db.close();
    }
  });

  it("RLS: an owner reads only their own scheduled posts, never another owner's", async () => {
    const db = await openDb();
    try {
      await asUser(
        db,
        ownerA,
        `insert into public.scheduled_posts (owner_id, studio_design_id, caption, platforms, scheduled_at, created_by)
         values ($1, $2, 'x', array['tiktok'], $3, $1)`,
        [ownerA, designA, future()],
      );
      const own = await asUser(db, ownerA, `select * from public.scheduled_posts where owner_id = $1`, [ownerA]);
      expect(own.rows).toHaveLength(1);
      const stranger = await asUser(db, ownerB, `select * from public.scheduled_posts where owner_id = $1`, [ownerA]);
      expect(stranger.rows).toHaveLength(0);

      // A stranger cannot insert a post under someone else's identity either.
      await expect(
        asUser(
          db,
          ownerB,
          `insert into public.scheduled_posts (owner_id, studio_design_id, caption, platforms, scheduled_at, created_by)
           values ($1, $2, 'x', array['instagram'], $3, $4)`,
          [ownerA, designA, future(), ownerB],
        ),
      ).rejects.toThrow();
    } finally {
      await db.close();
    }
  });

  it("claim_due_scheduled_posts atomically claims exactly the due rows, never twice, never early", async () => {
    const db = await openDb();
    try {
      const due = await asUser(
        db,
        ownerA,
        `insert into public.scheduled_posts (owner_id, studio_design_id, caption, platforms, scheduled_at, created_by)
         values ($1, $2, 'due now', array['instagram'], $3, $1) returning id`,
        [ownerA, designA, past()],
      );
      const notDue = await asUser(
        db,
        ownerA,
        `insert into public.scheduled_posts (owner_id, studio_design_id, caption, platforms, scheduled_at, created_by)
         values ($1, $2, 'later', array['facebook'], $3, $1) returning id`,
        [ownerA, designA, future()],
      );

      const claimed = await asService(db, `select * from public.claim_due_scheduled_posts(10)`);
      expect(claimed.rows.map((r) => r.id)).toEqual([due.rows[0]!.id]);
      expect(claimed.rows[0]!.status).toBe("due");

      // The not-yet-due post is untouched and still claimable later, not early.
      const notDueRow = await asUser(db, ownerA, `select status from public.scheduled_posts where id = $1`, [notDue.rows[0]!.id]);
      expect(notDueRow.rows[0]!.status).toBe("scheduled");

      // Calling again claims nothing new — no double delivery of the same post.
      const second = await asService(db, `select * from public.claim_due_scheduled_posts(10)`);
      expect(second.rows).toHaveLength(0);
    } finally {
      await db.close();
    }
  });

  it("a signed-in user cannot call claim_due_scheduled_posts directly (service-role only)", async () => {
    const db = await openDb();
    try {
      await expect(asUser(db, ownerA, `select * from public.claim_due_scheduled_posts(10)`)).rejects.toThrow();
    } finally {
      await db.close();
    }
  });
});
