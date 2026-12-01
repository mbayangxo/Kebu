/**
 * Real-SQL verification of supabase/migrations/20261130010000_personal_connections.sql
 * — the table app/api/people/connections/route.ts, app/api/people/find/route.ts
 * and app/api/library/shares/route.ts have always queried but that, until
 * this migration, never existed anywhere (confirmed by grep across every
 * migration file, and by a live read-only check against the designated QA
 * Supabase project). Loopback PGlite fixture only — not hosted verification.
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
    insert into auth.users(id) values ('${alice}'),('${bob}'),('${carol}');
  `);
  await db.exec(readFileSync(resolve("supabase/migrations/20261130010000_personal_connections.sql"), "utf8"));
  return db;
}

async function asUser(db: Db, userId: string, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; set request.jwt.claim.sub = '${userId}'; set role authenticated;`);
  return db.query(sql, params);
}

describe.skipIf(!root)("personal_connections (real RLS)", () => {
  it("a user can request a connection as themselves", async () => {
    const db = await openDb();
    const result = await asUser(db, alice,
      `insert into personal_connections(requester_id, addressee_id) values ($1, $2) returning id, status, requester_id, addressee_id`,
      [alice, bob]);
    expect(result.rows[0]).toMatchObject({ status: "pending", requester_id: alice, addressee_id: bob });
    await db.close();
  }, 30_000);

  it("cannot request a connection pretending to be someone else", async () => {
    const db = await openDb();
    await expect(asUser(db, alice,
      `insert into personal_connections(requester_id, addressee_id) values ($1, $2)`,
      [bob, carol]),
    ).rejects.toThrow();
    await db.close();
  }, 30_000);

  it("cannot request a connection to yourself", async () => {
    const db = await openDb();
    await expect(asUser(db, alice,
      `insert into personal_connections(requester_id, addressee_id) values ($1, $1)`,
      [alice]),
    ).rejects.toThrow();
    await db.close();
  }, 30_000);

  it("a server-supplied status on insert is ignored — the DB always starts a new connection pending, even if the client sends 'accepted'", async () => {
    const db = await openDb();
    const result = await asUser(db, alice,
      `insert into personal_connections(requester_id, addressee_id, status) values ($1, $2, 'accepted') returning status, responded_at`,
      [alice, bob]);
    expect(result.rows[0]).toMatchObject({ status: "pending", responded_at: null });
    await db.close();
  }, 30_000);

  it("requested_at/responded_at are not even grantable to the client on insert", async () => {
    const db = await openDb();
    await expect(asUser(db, alice,
      `insert into personal_connections(requester_id, addressee_id, responded_at) values ($1, $2, now())`,
      [alice, bob]),
    ).rejects.toThrow(/permission denied/);
    await db.close();
  }, 30_000);

  it("the same pair cannot have two connection rows, in either direction", async () => {
    const db = await openDb();
    await asUser(db, alice, `insert into personal_connections(requester_id, addressee_id) values ($1, $2)`, [alice, bob]);
    await expect(asUser(db, bob, `insert into personal_connections(requester_id, addressee_id) values ($1, $2)`, [bob, alice])).rejects.toThrow();
    await db.close();
  }, 30_000);

  it("only the addressee can accept a pending request; the requester cannot self-accept", async () => {
    const db = await openDb();
    const created = await asUser(db, alice, `insert into personal_connections(requester_id, addressee_id) values ($1, $2) returning id`, [alice, bob]);
    const id = created.rows[0].id as string;
    await expect(asUser(db, alice, `update personal_connections set status = 'accepted' where id = $1`, [id])).rejects.toThrow();
    const accepted = await asUser(db, bob, `update personal_connections set status = 'accepted' where id = $1 returning status, responded_at`, [id]);
    expect(accepted.rows[0].status).toBe("accepted");
    expect(accepted.rows[0].responded_at).not.toBeNull();
    await db.close();
  }, 30_000);

  it("the addressee can decline a pending request", async () => {
    const db = await openDb();
    const created = await asUser(db, alice, `insert into personal_connections(requester_id, addressee_id) values ($1, $2) returning id`, [alice, bob]);
    const id = created.rows[0].id as string;
    const declined = await asUser(db, bob, `update personal_connections set status = 'declined' where id = $1 returning status`, [id]);
    expect(declined.rows[0].status).toBe("declined");
    await db.close();
  }, 30_000);

  it("either party can block, from any state, but a stranger cannot touch the row at all", async () => {
    const db = await openDb();
    const created = await asUser(db, alice, `insert into personal_connections(requester_id, addressee_id) values ($1, $2) returning id`, [alice, bob]);
    const id = created.rows[0].id as string;
    await asUser(db, bob, `update personal_connections set status = 'accepted' where id = $1`, [id]);
    const blockedByRequester = await asUser(db, alice, `update personal_connections set status = 'blocked' where id = $1 returning status`, [id]);
    expect(blockedByRequester.rows[0].status).toBe("blocked");

    const other = await asUser(db, alice, `insert into personal_connections(requester_id, addressee_id) values ($1, $2) returning id`, [alice, carol]);
    const otherId = other.rows[0].id as string;
    const strangerUpdate = await asUser(db, bob, `update personal_connections set status = 'blocked' where id = $1 returning status`, [otherId]);
    expect(strangerUpdate.rows).toHaveLength(0); // RLS hides the row entirely from a non-participant
    const strangerSelect = await asUser(db, bob, `select id from personal_connections where id = $1`, [otherId]);
    expect(strangerSelect.rows).toHaveLength(0);
    await db.close();
  }, 30_000);

  it("a connection's identity (requester/addressee) can never be reassigned", async () => {
    const db = await openDb();
    const created = await asUser(db, alice, `insert into personal_connections(requester_id, addressee_id) values ($1, $2) returning id`, [alice, bob]);
    const id = created.rows[0].id as string;
    await expect(asUser(db, bob, `update personal_connections set addressee_id = $2 where id = $1`, [id, carol])).rejects.toThrow();
    await db.close();
  }, 30_000);

  it("either side can delete (cancel a pending request, or end an existing connection) — a stranger cannot", async () => {
    const db = await openDb();
    const created = await asUser(db, alice, `insert into personal_connections(requester_id, addressee_id) values ($1, $2) returning id`, [alice, bob]);
    const id = created.rows[0].id as string;
    const strangerDelete = await asUser(db, carol, `delete from personal_connections where id = $1 returning id`, [id]);
    expect(strangerDelete.rows).toHaveLength(0);
    const requesterDelete = await asUser(db, alice, `delete from personal_connections where id = $1 returning id`, [id]);
    expect(requesterDelete.rows).toHaveLength(1);
    await db.close();
  }, 30_000);

  it("both sides of an accepted connection can read it; an unrelated third party sees nothing", async () => {
    const db = await openDb();
    const created = await asUser(db, alice, `insert into personal_connections(requester_id, addressee_id) values ($1, $2) returning id`, [alice, bob]);
    const id = created.rows[0].id as string;
    await asUser(db, bob, `update personal_connections set status = 'accepted' where id = $1`, [id]);
    const aliceSees = await asUser(db, alice, `select id from personal_connections where id = $1`, [id]);
    const bobSees = await asUser(db, bob, `select id from personal_connections where id = $1`, [id]);
    const carolSees = await asUser(db, carol, `select id from personal_connections where id = $1`, [id]);
    expect(aliceSees.rows).toHaveLength(1);
    expect(bobSees.rows).toHaveLength(1);
    expect(carolSees.rows).toHaveLength(0);
    await db.close();
  }, 30_000);
});
