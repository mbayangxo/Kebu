/**
 * Real-SQL verification of supabase/rollouts/studio-ugc-submissions.sql applied verbatim,
 * through its own real RLS policies — not a reimplementation. Same PGlite convention as
 * tests/studio/ad-variant-metrics.local.test.ts. The real point of this test: TWO separate
 * tenant boundaries (business owner vs. submitter), not just one.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
type Db = { exec: (sql: string) => Promise<unknown>; query: <T = Record<string, unknown>>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }>; close: () => Promise<void> };

const owner = "11111111-1111-4111-8111-111111111111";
const submitterA = "22222222-2222-4222-8222-222222222222";
const submitterB = "33333333-3333-4333-8333-333333333333";

async function openDb(scoped = false): Promise<Db> {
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
    create table public.businesses(id uuid primary key default gen_random_uuid(), created_by uuid not null references auth.users(id), created_at timestamptz default now());
    create table public.studio_campaign_projects(id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users(id), business_id uuid, title text not null default 'Campaign', design_ids uuid[] not null default '{}', created_at timestamptz default now(), updated_at timestamptz default now());
    insert into auth.users(id) values ('${owner}'), ('${submitterA}'), ('${submitterB}');
  `);
  if (scoped) {
    await db.exec(`
      create schema storage;
      create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint);
      create table storage.objects(bucket_id text);
      alter table storage.objects enable row level security;
      grant usage on schema storage to authenticated;
      grant select on storage.objects to authenticated;
      create policy broad_test_read on storage.objects for select to authenticated using (true);
    `);
  }
  await db.exec(readFileSync(resolve(scoped
    ? "supabase/migrations/20261229010003_scoped_ugc_intake.sql"
    : "supabase/rollouts/studio-ugc-submissions.sql"), "utf8"));
  return db;
}

async function asUser(db: Db, userId: string, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; set request.jwt.claim.sub = '${userId}'; set role authenticated;`);
  return db.query(sql, params);
}

describe.skipIf(!root)("studio_ugc_submissions rollout, through real RLS", () => {
  it("the owner sees every submission to their campaign; each submitter sees only their own — two real, separately-isolated boundaries", async () => {
    const db = await openDb();
    try {
      const campaign = await asUser(db, owner, "insert into studio_campaign_projects(owner_id, title) values ($1,'Launch') returning id", [owner]);
      const campaignId = campaign.rows[0]!.id as string;

      await asUser(
        db,
        submitterA,
        "insert into studio_ugc_submissions(owner_id, campaign_id, submitter_user_id, media_url, media_kind, consent_text) values ($1,$2,$3,'https://example.com/a.jpg','image','I consent (A)')",
        [owner, campaignId, submitterA],
      );
      await asUser(
        db,
        submitterB,
        "insert into studio_ugc_submissions(owner_id, campaign_id, submitter_user_id, media_url, media_kind, consent_text) values ($1,$2,$3,'https://example.com/b.jpg','image','I consent (B)')",
        [owner, campaignId, submitterB],
      );

      // The owner's own review queue sees BOTH real submissions.
      const ownerView = await asUser(db, owner, "select consent_text from studio_ugc_submissions where campaign_id=$1 order by consent_text", [campaignId]);
      expect(ownerView.rows.map((r) => r.consent_text)).toEqual(["I consent (A)", "I consent (B)"]);

      // Submitter A's own "my submissions" view sees only their own — not B's.
      const aView = await asUser(db, submitterA, "select consent_text from studio_ugc_submissions where campaign_id=$1", [campaignId]);
      expect(aView.rows).toHaveLength(1);
      expect(aView.rows[0]!.consent_text).toBe("I consent (A)");

      // Submitter B cannot see A's submission either, under their own real RLS-scoped query.
      const bView = await asUser(db, submitterB, "select consent_text from studio_ugc_submissions where consent_text='I consent (A)'", []);
      expect(bView.rows).toHaveLength(0);

      // A business cannot submit its own content as UGC — the real CHECK fires even under RLS.
      await expect(
        asUser(
          db,
          owner,
          "insert into studio_ugc_submissions(owner_id, campaign_id, submitter_user_id, media_url, media_kind, consent_text) values ($1,$2,$1,'https://example.com/c.jpg','image','self')",
          [owner, campaignId],
        ),
      ).rejects.toThrow();

      // Submitter A cannot approve/reject their own submission (that's the owner's privilege
      // only) — no policy grants a submitter UPDATE at all, so RLS silently filters the row
      // out of the UPDATE's own USING clause (real Postgres RLS behavior: zero rows affected,
      // not an error) rather than rejecting the statement outright. Confirmed two ways: zero
      // rows actually changed, and the owner's own later read still sees 'pending'.
      const attemptedUpdate = await asUser(db, submitterA, "update studio_ugc_submissions set status='approved' where consent_text='I consent (A)' returning id");
      expect(attemptedUpdate.rows).toHaveLength(0);
      const stillPending = await asUser(db, owner, "select status from studio_ugc_submissions where consent_text='I consent (A)'");
      expect(stillPending.rows[0]!.status).toBe("pending");
    } finally {
      await db.close();
    }
  });
});

describe.skipIf(!root)("scoped UGC invitation migration", () => {
  it("consumes one invitation and isolates consent, review and private media", async () => {
    const db = await openDb(true);
    try {
      const campaign = await db.query<{ id: string }>(
        "insert into studio_campaign_projects(owner_id) values ($1) returning id", [owner],
      );
      const campaignId = campaign.rows[0]!.id;
      const invitation = await db.query<{ id: string }>(
        "insert into studio_ugc_invitations(campaign_id, invited_email) values ($1,'invited@example.test') returning id",
        [campaignId],
      );
      const code = invitation.rows[0]!.id;
      const submissionId = "44444444-4444-4444-8444-444444444444";
      const object = campaignId + "/" + submissionId;
      const accept = "select accept_studio_ugc_invitation($1,$2,$3,$4,$5,'Name','',$6,'image') as id";
      const args = [code, campaignId, submitterA, "invited@example.test", submissionId, object];
      await expect(asUser(db, submitterA, accept, args)).rejects.toMatchObject({ code: "42501" });
      await db.exec("reset role; set role service_role");
      expect((await db.query(accept, [code, campaignId, submitterB, "other@example.test", submissionId, object])).rows[0]?.id).toBeNull();
      expect((await db.query(accept, args)).rows[0]?.id).toBe(submissionId);
      expect((await db.query(accept, args)).rows[0]?.id).toBeNull();
      await db.exec("reset role; insert into storage.objects values ('studio-ugc-private'), ('public-test')");
      expect((await asUser(db, submitterB, "select id from studio_ugc_submissions")).rows).toEqual([]);
      expect((await asUser(db, submitterA, "select consent_text, status, media_object_key from studio_ugc_submissions")).rows[0])
        .toMatchObject({ status: "pending", media_object_key: object, consent_text: expect.stringContaining("permission") });
      expect((await asUser(db, submitterA, "select bucket_id from storage.objects")).rows).toEqual([{ bucket_id: "public-test" }]);
      await expect(asUser(db, owner, "update studio_ugc_submissions set consent_text='changed'")).rejects.toMatchObject({ code: "42501" });
      expect((await asUser(db, owner, "update studio_ugc_submissions set status='approved', reviewed_by=$1 returning status", [owner])).rows)
        .toEqual([{ status: "approved" }]);
    } finally { await db.close(); }
  });
});
