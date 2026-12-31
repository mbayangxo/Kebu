import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { expect, it } from "vitest";

it("rolls back an invalid replacement and restores populated or blank drafts", async () => {
  const db = new PGlite({ extensions: { pgcrypto } });
  const owner = "00000000-0000-4000-8000-000000000001";
  const stranger = "00000000-0000-4000-8000-000000000002";
  const project = "00000000-0000-4000-8000-000000000003";
  const section = "00000000-0000-4000-8000-000000000004";
  try {
    await db.exec(`
      create schema auth;
      create role anon; create role authenticated; create role service_role bypassrls;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
      create function auth.role() returns text language sql stable as $$select current_user::text$$;
      grant usage on schema auth to authenticated;
      alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
      insert into auth.users values ('${owner}'), ('${stranger}');
    `);
    for (const migration of [
      "20260919101806_kebu_id_draft_business.sql",
      "20260919101807_create_projects.sql",
      "20260919101808_site_products_and_create_designs.sql",
      "20260919101809_website_builder.sql",
      "20260924040000_page_device_layouts.sql",
      "20260930005900_builder_schema_meta.sql",
      "20260930010000_kcd_document_storage.sql",
      "20261005065700_projects_seo_and_site_chrome.sql",
      "20261227020000_atomic_website_replacement.sql",
      "20261230210000_allow_empty_website_drafts.sql",
    ]) await db.exec(readFileSync("supabase/migrations/" + migration, "utf8"));

    await db.query("insert into projects (id, owner_id, title) values ($1, $2, 'Original')", [project, owner]);
    await db.query("insert into project_pages (project_id, slug, title) values ($1, 'original', 'Original')", [project]);
    await db.exec("set role authenticated");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [stranger]);
    const page = {
      slug: "home", title: "Home", deviceLayouts: { mobile: { sectionOrder: [section] } },
      sections: [{ id: section, type: "hero", props: { heading: "Restored" } }],
    };
    const restore = (pages: (typeof page)[]) => db.query(
      "select replace_website_draft($1, $2, $2, 'Restore', $3) as version",
      [project, owner, JSON.stringify({ schemaVersion: "website-v1", title: "Restored", theme: {}, pages })],
    );
    await expect(restore([page])).rejects.toMatchObject({ code: "42501" });
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [owner]);
    await expect(restore([page, { ...page, slug: "!" }])).rejects.toMatchObject({ code: "23514" });
    expect((await db.query("select slug from project_pages")).rows).toEqual([{ slug: "original" }]);
    expect((await db.query("select title from projects")).rows).toEqual([{ title: "Original" }]);
    expect((await db.query("select version_number from website_versions")).rows).toEqual([]);
    expect((await restore([page])).rows).toEqual([{ version: 1 }]);
    expect((await db.query("select device_layouts from project_pages")).rows)
      .toEqual([{ device_layouts: page.deviceLayouts }]);
    expect((await db.query("select id, props from project_sections")).rows)
      .toEqual([{ id: section, props: { heading: "Restored" } }]);
    expect((await db.query("select version_number from website_versions")).rows).toEqual([{ version_number: 1 }]);
    const blankPage = { ...page, deviceLayouts: { mobile: { sectionOrder: [] } }, sections: [] };
    expect((await restore([blankPage])).rows).toEqual([{ version: 2 }]);
    expect((await db.query("select slug from project_pages")).rows).toEqual([{ slug: "home" }]);
    expect((await db.query("select id from project_sections")).rows).toEqual([]);
    expect((await db.query("select version_number from website_versions order by version_number")).rows)
      .toEqual([{ version_number: 1 }, { version_number: 2 }]);
  } finally {
    await db.close();
  }
}, 20000);
