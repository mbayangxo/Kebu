/**
 * Real-SQL verification of supabase/migrations/20261130020000_space_direct_channels.sql
 * — real 1:1 chat between two accepted personal_connections, built on top of
 * the existing space_channels/space_messages (20260920082000_space_chat.sql).
 * Loopback PGlite fixture only — not hosted verification.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
type Db = { exec: (sql: string) => Promise<unknown>; query: <T = Record<string, unknown>>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }>; close: () => Promise<void> };

const alice = "11111111-1111-4111-8111-111111111111";
const bob = "22222222-2222-4222-8222-222222222222";
const carol = "33333333-3333-4333-8333-333333333333";
const founder = "44444444-4444-4444-8444-444444444444";
const employee = "55555555-5555-4555-8555-555555555555";
const businessId = "66666666-6666-4666-8666-666666666666";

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
    grant usage on schema public, auth to authenticated, anon, service_role;
    grant execute on all functions in schema auth to authenticated, anon, service_role;
    create or replace function public.set_updated_at() returns trigger language plpgsql as $$begin new.updated_at = now(); return new; end$$;
    create table public.businesses(id uuid primary key default gen_random_uuid(), created_by uuid not null references auth.users(id));
    create table public.business_members(
      id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete cascade,
      user_id uuid not null references auth.users(id) on delete cascade,
      role text not null check (role in ('founder','cofounder','beneficial_owner','director','administrator','finance_manager','store_manager','developer','designer','employee','accountant','legal_representative','viewer')),
      status text not null default 'active' check (status in ('pending','active','removed')),
      unique(business_id,user_id)
    );
    alter table public.business_members enable row level security;
    create policy "members select own" on public.business_members for select using (user_id = auth.uid());
    insert into auth.users(id) values ('${alice}'),('${bob}'),('${carol}'),('${founder}'),('${employee}');
    insert into public.businesses(id, created_by) values ('${businessId}', '${founder}');
    insert into public.business_members(business_id, user_id, role, status) values
      ('${businessId}', '${founder}', 'founder', 'active'),
      ('${businessId}', '${employee}', 'employee', 'active');
    -- Minimal stand-in for the real rooms table (20260920085000_kebu_rooms.sql)
    -- — the migration under test grants INSERT on space_channels.room_id,
    -- which real chronology already has that column (and its FK target)
    -- in place for by the time it runs; this fixture needs the same shape.
    create table public.rooms(id uuid primary key default gen_random_uuid());
  `);
  await db.exec(readFileSync(resolve("supabase/migrations/20260920082000_space_chat.sql"), "utf8"));
  await db.exec(`alter table public.space_channels add column if not exists room_id uuid references public.rooms(id) on delete cascade;`);
  await db.exec(readFileSync(resolve("supabase/migrations/20261130010000_personal_connections.sql"), "utf8"));
  await db.exec(readFileSync(resolve("supabase/migrations/20261130020000_space_direct_channels.sql"), "utf8"));
  return db;
}

async function asUser(db: Db, userId: string, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; set request.jwt.claim.sub = '${userId}'; set role authenticated;`);
  return db.query(sql, params);
}

async function connect(db: Db, a: string, b: string) {
  const created = await asUser(db, a, `insert into personal_connections(requester_id, addressee_id) values ($1, $2) returning id`, [a, b]);
  await asUser(db, b, `update personal_connections set status = 'accepted' where id = $1`, [created.rows[0].id]);
}

describe.skipIf(!root)("space_start_direct_channel + direct chat RLS (real SQL)", () => {
  it("refuses to start a direct channel without an accepted connection", async () => {
    const db = await openDb();
    await expect(asUser(db, alice, `select space_start_direct_channel($1)`, [bob])).rejects.toThrow(/accepted connections/);
    await db.close();
  }, 30_000);

  it("creates a real direct channel with exactly the two participants, once connected", async () => {
    const db = await openDb();
    await connect(db, alice, bob);
    const result = await asUser(db, alice, `select space_start_direct_channel($1) as id`, [bob]);
    const channelId = result.rows[0].id as string;
    expect(channelId).toBeTruthy();

    const channel = await asUser(db, alice, `select kind, business_id from space_channels where id = $1`, [channelId]);
    expect(channel.rows[0]).toMatchObject({ kind: "direct", business_id: null });

    const participants = await asUser(db, alice, `select user_id from space_channel_participants where channel_id = $1 order by user_id`, [channelId]);
    expect(participants.rows.map((r) => r.user_id).sort()).toEqual([alice, bob].sort());
    await db.close();
  }, 30_000);

  it("is idempotent: calling it again for the same pair (either direction) returns the same channel, no duplicate", async () => {
    const db = await openDb();
    await connect(db, alice, bob);
    const first = await asUser(db, alice, `select space_start_direct_channel($1) as id`, [bob]);
    const second = await asUser(db, bob, `select space_start_direct_channel($1) as id`, [alice]);
    expect(second.rows[0].id).toBe(first.rows[0].id);
    const count = await asUser(db, alice, `select count(*)::int as n from space_channels where kind = 'direct'`);
    expect(count.rows[0].n).toBe(1);
    await db.close();
  }, 30_000);

  it("both participants can read the channel, its participant rows, and send/read messages; a stranger sees nothing", async () => {
    const db = await openDb();
    await connect(db, alice, bob);
    const result = await asUser(db, alice, `select space_start_direct_channel($1) as id`, [bob]);
    const channelId = result.rows[0].id as string;

    const aliceReadsChannel = await asUser(db, alice, `select id from space_channels where id = $1`, [channelId]);
    const bobReadsChannel = await asUser(db, bob, `select id from space_channels where id = $1`, [channelId]);
    const carolReadsChannel = await asUser(db, carol, `select id from space_channels where id = $1`, [channelId]);
    expect(aliceReadsChannel.rows).toHaveLength(1);
    expect(bobReadsChannel.rows).toHaveLength(1);
    expect(carolReadsChannel.rows).toHaveLength(0);

    await asUser(db, alice, `insert into space_messages(channel_id, author_id, body) values ($1, $2, 'Hey Bob!')`, [channelId, alice]);
    const bobReadsMessages = await asUser(db, bob, `select body from space_messages where channel_id = $1`, [channelId]);
    expect(bobReadsMessages.rows).toHaveLength(1);
    const carolReadsMessages = await asUser(db, carol, `select body from space_messages where channel_id = $1`, [channelId]);
    expect(carolReadsMessages.rows).toHaveLength(0);

    await expect(asUser(db, carol, `insert into space_messages(channel_id, author_id, body) values ($1, $2, 'butting in')`, [channelId, carol])).rejects.toThrow();

    // Bob can also see Alice's own participant row (fellow participant), not only his own.
    const bobReadsParticipants = await asUser(db, bob, `select user_id from space_channel_participants where channel_id = $1`, [channelId]);
    expect(bobReadsParticipants.rows).toHaveLength(2);
    await db.close();
  }, 30_000);

  it("a direct channel cannot be started with a declined or merely-pending connection", async () => {
    const db = await openDb();
    const created = await asUser(db, alice, `insert into personal_connections(requester_id, addressee_id) values ($1, $2) returning id`, [alice, carol]);
    await expect(asUser(db, alice, `select space_start_direct_channel($1)`, [carol])).rejects.toThrow(/accepted connections/);
    await asUser(db, carol, `update personal_connections set status = 'declined' where id = $1`, [created.rows[0].id]);
    await expect(asUser(db, alice, `select space_start_direct_channel($1)`, [carol])).rejects.toThrow(/accepted connections/);
    await db.close();
  }, 30_000);

  it("a plain authenticated client cannot set kind directly (only the RPC can create a 'direct' row)", async () => {
    const db = await openDb();
    await expect(asUser(db, alice, `insert into space_channels(created_by, business_id, kind, name) values ($1, null, 'direct', 'sneaky')`, [alice])).rejects.toThrow(/permission denied/);
    await db.close();
  }, 30_000);

  it("regression: narrowing the INSERT grant to exclude `kind` still leaves room_id insertable — app/api/rooms/route.ts's existing room-chat-channel creation sends it", async () => {
    const db = await openDb();
    const room = await db.query(`insert into public.rooms default values returning id`);
    const result = await asUser(db, alice,
      `insert into space_channels(created_by, business_id, room_id, name) values ($1, null, $2, 'Room chat') returning id, kind`,
      [alice, room.rows[0].id]);
    expect(result.rows[0].kind).toBe("personal");
    await db.close();
  }, 30_000);

  it("regression: existing personal and business channels are unaffected — kind is still derived correctly, and business-member access still works", async () => {
    const db = await openDb();
    const personal = await asUser(db, alice, `insert into space_channels(created_by, business_id, name) values ($1, null, 'My notes') returning id, kind`, [alice]);
    expect(personal.rows[0].kind).toBe("personal");
    const strangerReadsPersonal = await asUser(db, bob, `select id from space_channels where id = $1`, [personal.rows[0].id]);
    expect(strangerReadsPersonal.rows).toHaveLength(0);

    const business = await asUser(db, founder, `insert into space_channels(created_by, business_id, name) values ($1, $2, 'Team room') returning id, kind`, [founder, businessId]);
    expect(business.rows[0].kind).toBe("business");
    const employeeReadsBusiness = await asUser(db, employee, `select id from space_channels where id = $1`, [business.rows[0].id]);
    expect(employeeReadsBusiness.rows).toHaveLength(1);
    await db.close();
  }, 30_000);
});
