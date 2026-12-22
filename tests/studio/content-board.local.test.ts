import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it } from "vitest";
import { contentWeek } from "@/lib/studio/content-board";

const root = process.env.KEBU_LOCAL_PGLITE_ROOT;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [admin, member, outsider, business, design, otherDesign, video] = [1,2,3,4,5,6,7].map(id);

it("groups dates by Monday through Sunday without shifting across time zones", () => {
  expect(contentWeek("2026-12-13")).toEqual(["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]);
  expect(contentWeek("2027-01-01", 1)[0]).toBe("2027-01-04");
});

it.skipIf(!root)("persists the manual workflow with workspace isolation, asset validation and a real approval boundary", async () => {
  const { PGlite } = await import(pathToFileURL(resolve(root!, "dist/index.js")).href);
  const db = new PGlite();
  const as = async (actor: string) => db.exec(`reset role; set request.jwt.claim.sub = '${actor}'; set role authenticated;`);
  const insert = (actor: string, asset: string) => db.query(`insert into public.studio_content_cards (owner_id,business_id,title,caption,channel,planned_date,design_id,handoff)
    values ($1,$2,'Launch','Caption','Instagram','2026-12-11',$3,'Give to the social team') returning id,status`, [actor,business,asset]);
  try {
    await db.exec(`create role authenticated; create role anon; create schema auth;
      grant usage on schema auth,public to authenticated,anon;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      create table public.businesses(id uuid primary key);
      create table public.business_members(business_id uuid,user_id uuid,status text,role text);
      create table public.create_designs(id uuid primary key,owner_id uuid,business_id uuid);
      create table public.studio_video_projects(id uuid primary key,owner_id uuid,business_id uuid);
      grant select on public.business_members,public.create_designs,public.studio_video_projects to authenticated;
      insert into auth.users values ('${admin}'),('${member}'),('${outsider}');
      insert into public.businesses values ('${business}');
      insert into public.business_members values ('${business}','${admin}','active','administrator'),('${business}','${member}','active','member');
      insert into public.create_designs values ('${design}','${member}','${business}'),('${otherDesign}','${outsider}',null);
      insert into public.studio_video_projects values ('${video}','${member}','${business}');`);
    await db.exec(readFileSync(resolve("supabase/migrations/20261211074527_studio_content_board.sql"), "utf8"));
    await as(member);
    await expect(insert(member,otherDesign)).rejects.toThrow(/does not belong/);
    expect((await insert(member,design)).rows[0]).toMatchObject({ status: "draft" });
    await db.query("update public.studio_content_cards set design_id=null, video_id=$1, title='Launch video'", [video]);
    await expect(db.exec("update public.studio_content_cards set status='posted'")).rejects.toThrow(/Invalid board transition/);
    await db.exec("update public.studio_content_cards set status='review'");
    await expect(db.exec("update public.studio_content_cards set status='approved'")).rejects.toThrow(/administrator/);
    await db.exec("update public.studio_content_cards set status='draft'");
    await db.exec("update public.studio_content_cards set caption='Revised draft caption'");
    await db.exec("update public.studio_content_cards set status='review'");
    await as(outsider);
    expect((await db.query("select id from public.studio_content_cards")).rows).toEqual([]);
    await expect(insert(outsider,design)).rejects.toThrow();
    await as(admin);
    await db.exec("update public.studio_content_cards set status='approved'");
    await expect(db.exec("update public.studio_content_cards set caption='Unapproved revision'")).rejects.toThrow(/Only drafts/);
    await as(member);
    await db.exec("update public.studio_content_cards set status='handoff'");
    await db.exec("update public.studio_content_cards set status='posted'");
    expect((await db.query("select status,approved_by,posted_by,video_id from public.studio_content_cards")).rows).toEqual([
      { status: "posted", approved_by: admin, posted_by: member, video_id: video },
    ]);
  } finally { await db.close(); }
}, 20_000);
