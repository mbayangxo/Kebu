/**
 * Real-SQL verification of supabase/rollouts/creative-assets-marketplace-payload-kinds.sql
 * applied verbatim, through the real RLS policies from
 * 20261020030000_studio_creative_assets_marketplace.sql — not a reimplementation.
 * Same PGlite convention as creative-assets-marketplace.local.test.ts (real
 * Postgres engine, in-process, no Docker). The rollout's own CHECK constraints
 * (shape, kind vocabulary) are separately covered, with a real server process,
 * by tests/studio/creative-assets-payload-kinds.db.test.ts; this file's job is
 * specifically the *real RLS* boundary this rollout's new column sits inside —
 * does an existing, unmodified policy correctly cover a payload-kind row too,
 * or does it quietly need its own rule.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
type Db = { exec: (sql: string) => Promise<unknown>; query: <T = Record<string, unknown>>(sql: string, args?: unknown[]) => Promise<{ rows: T[] }>; close: () => Promise<void> };

const devA = "11111111-1111-4111-8111-111111111111";
const stranger = "33333333-3333-4333-8333-333333333333";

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
    insert into auth.users(id) values ('${devA}'), ('${stranger}');
  `);
  await db.exec(readFileSync(resolve("supabase/migrations/20261020030000_studio_creative_assets_marketplace.sql"), "utf8"));
  await db.exec(readFileSync(resolve("supabase/rollouts/creative-assets-marketplace-payload-kinds.sql"), "utf8"));
  return db;
}

async function asUser(db: Db, userId: string, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; set request.jwt.claim.sub = '${userId}'; set role authenticated;`);
  return db.query(sql, params);
}

describe.skipIf(!root)("Creative Assets Marketplace payload-kinds rollout, through real RLS", () => {
  it("an existing, unmodified RLS policy already covers a payload-kind row with no new rule needed", { timeout: 20000 }, async () => {
    const db = await openDb();
    try {
      await asUser(db, devA, "insert into developer_profiles(user_id, display_name, status, reviewed_at) values ($1,'Dev A','approved',now())", [devA]);
      const devARow = await asUser(db, devA, "select id from developer_profiles where user_id=$1", [devA]);
      const devAId = devARow.rows[0]!.id as string;

      // Approved developer A publishes a free motion_preset listing — a payload, no file_url.
      await asUser(
        db,
        devA,
        "insert into marketplace_creative_assets(developer_id, slug, kind, name, payload, price_cents, status) values ($1,'pop-in-preset','motion_preset','Pop in',$2::jsonb,0,'published')",
        [devAId, JSON.stringify({ version: 1, name: "Pop in", sourceType: "image", motion: { preset: "fade_up" } })],
      );
      const published = await asUser(db, stranger, "select name, payload, file_url from marketplace_creative_assets where developer_id=$1", [devAId]);
      expect(published.rows[0]?.name).toBe("Pop in");
      expect((published.rows[0]?.payload as { name?: string })?.name).toBe("Pop in");
      expect(published.rows[0]?.file_url).toBeNull();

      // A stranger cannot forge a listing under devA's identity, payload kind included —
      // the same existing WITH CHECK (approved developer owns the row) already applies.
      await expect(
        asUser(
          db,
          stranger,
          "insert into marketplace_creative_assets(developer_id, slug, kind, name, payload, price_cents, status) values ($1,'forged-preset','motion_preset','Forged',$2::jsonb,0,'published')",
          [devAId, JSON.stringify({ version: 1, name: "Forged", sourceType: "image" })],
        ),
      ).rejects.toThrow();

      // The shape check (exactly one of file_url/payload) still holds under RLS too, not
      // only for a superuser connection.
      await expect(
        asUser(
          db,
          devA,
          "insert into marketplace_creative_assets(developer_id, slug, kind, name, price_cents, status) values ($1,'neither-preset','motion_preset','Neither',0,'published')",
          [devAId],
        ),
      ).rejects.toThrow();
    } finally {
      await db.close();
    }
  });

  it("a component listing round-trips a real Kebu Code template payload and is acquirable into another user's library", { timeout: 20000 }, async () => {
    const db = await openDb();
    try {
      await asUser(db, devA, "insert into developer_profiles(user_id, display_name, status, reviewed_at) values ($1,'Dev A','approved',now())", [devA]);
      const devAId = (await asUser(db, devA, "select id from developer_profiles where user_id=$1", [devA])).rows[0]!.id as string;

      const draft = { name: "CTA button", html: '<a href="{{href}}">{{label}}</a>', css: "", props: [{ key: "href", label: "Link", type: "url", default: "#" }, { key: "label", label: "Label", type: "text", default: "Go" }] };
      await asUser(
        db,
        devA,
        "insert into marketplace_creative_assets(developer_id, slug, kind, name, payload, price_cents, status) values ($1,'cta-button','component','CTA button',$2::jsonb,0,'published')",
        [devAId, JSON.stringify(draft)],
      );
      const assetId = (await asUser(db, stranger, "select id from marketplace_creative_assets where slug='cta-button'")).rows[0]!.id as string;

      // Stranger acquires it into their own library (free kind — same insert shape as any other free asset).
      await asUser(db, stranger, "insert into creative_asset_library(owner_id, asset_id, status) values ($1,$2,'owned')", [stranger, assetId]);
      const owned = await asUser(
        db,
        stranger,
        "select m.payload from creative_asset_library l join marketplace_creative_assets m on m.id=l.asset_id where l.owner_id=$1 and l.status='owned'",
        [stranger],
      );
      expect((owned.rows[0]?.payload as { html?: string })?.html).toContain("{{href}}");
    } finally {
      await db.close();
    }
  });

  it("an ad_template listing round-trips a real Advertising & Campaign Studio archetype payload and is acquirable into another user's library", { timeout: 20000 }, async () => {
    const db = await openDb();
    try {
      await asUser(db, devA, "insert into developer_profiles(user_id, display_name, status, reviewed_at) values ($1,'Dev A','approved',now())", [devA]);
      const devAId = (await asUser(db, devA, "select id from developer_profiles where user_id=$1", [devA])).rows[0]!.id as string;

      const template = { version: 1, name: "Hero launch", format: "static", archetype: "full_bleed_hero", suggestedCopy: { headline: "Glow starts here", cta: "Shop now" }, suggestedColors: { background: "#0F0D33", accent: "#E05A2B" } };
      await asUser(
        db,
        devA,
        "insert into marketplace_creative_assets(developer_id, slug, kind, name, payload, price_cents, status) values ($1,'hero-launch-template','ad_template','Hero launch',$2::jsonb,0,'published')",
        [devAId, JSON.stringify(template)],
      );
      const assetId = (await asUser(db, stranger, "select id from marketplace_creative_assets where slug='hero-launch-template'")).rows[0]!.id as string;

      await asUser(db, stranger, "insert into creative_asset_library(owner_id, asset_id, status) values ($1,$2,'owned')", [stranger, assetId]);
      const owned = await asUser(
        db,
        stranger,
        "select m.payload from creative_asset_library l join marketplace_creative_assets m on m.id=l.asset_id where l.owner_id=$1 and l.status='owned'",
        [stranger],
      );
      expect((owned.rows[0]?.payload as { archetype?: string })?.archetype).toBe("full_bleed_hero");
    } finally {
      await db.close();
    }
  });
});
