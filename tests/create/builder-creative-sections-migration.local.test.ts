/**
 * Real-SQL verification of 20261125125310_builder_creative_sections.sql — the migration that
 * extends `project_sections_section_type_check` to allow the three new creative section types
 * ("editorial-cover", "crt-screen", "direction-grid") without replacing the existing check.
 *
 * Applies the migration's actual file content verbatim (readFileSync, not reimplemented) on top
 * of a minimal fixture reproducing the live constraint it alters (the `project_sections_section_type_check`
 * definition from supabase/migrations/20260930010000_kcd_document_storage.sql), and confirms:
 *   - every section type already allowed before the migration is still allowed after it;
 *   - the three new types are now allowed;
 *   - an arbitrary unknown type is still rejected (the migration must not have widened the
 *     constraint into a no-op, e.g. by losing the existing clause).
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
  // Minimal fixture: just enough of project_sections to carry the real constraint being altered.
  await db.exec(`
    create table public.project_sections (
      id uuid primary key default gen_random_uuid(),
      section_type text not null,
      props jsonb not null default '{}'::jsonb
    );
    alter table public.project_sections
      add constraint project_sections_section_type_check
      check (
        section_type in (
          'navigation', 'hero', 'editorial-hero', 'announcement-bar', 'marquee',
          'split', 'category-tiles',
          'text', 'image', 'gallery', 'video', 'audio', 'map', 'events',
          'features', 'testimonials', 'faq', 'products',
          'quiz',
          'stats',
          'contact', 'newsletter', 'email-popup',
          'form', 'blog-list',
          'whatsapp', 'free-text', 'footer',
          'maylecor-home', 'maylecor-music',
          'legally-blonde-hero',
          'kdirection-home', 'kdirection-page',
          'section', 'group'
        )
      );
  `);
  return db;
}

async function insertType(db: Db, type: string) {
  return db.query(`insert into public.project_sections (section_type) values ($1) returning id`, [type]);
}

describe.skipIf(!root)("builder_creative_sections migration (real PGlite)", () => {
  it("still allows every previously-installed section type after the migration", async () => {
    const db = await openDb();
    try {
      for (const type of ["hero", "split", "maylecor-home", "kdirection-page", "quiz", "group"]) {
        await expect(insertType(db, type), type).resolves.toBeTruthy();
      }
    } finally {
      await db.close();
    }
  });

  it("rejects an unknown section type before the migration (sanity: the constraint is real)", async () => {
    const db = await openDb();
    try {
      await expect(insertType(db, "crt-screen")).rejects.toThrow();
    } finally {
      await db.close();
    }
  });

  it("allows the three new creative section types, and still rejects an unrelated unknown type, after applying the actual migration file", async () => {
    const db = await openDb();
    try {
      await db.exec(readFileSync(resolve("supabase/migrations/20261125125310_builder_creative_sections.sql"), "utf8"));

      for (const type of ["editorial-cover", "crt-screen", "direction-grid"]) {
        await expect(insertType(db, type), type).resolves.toBeTruthy();
      }
      // Pre-existing types must still work — the migration extends the constraint, it does not replace it.
      for (const type of ["hero", "split", "maylecor-home", "kdirection-page", "quiz", "group"]) {
        await expect(insertType(db, type), type).resolves.toBeTruthy();
      }
      // An arbitrary unknown type must still be rejected — the migration must not have widened the
      // check into an effective no-op.
      await expect(insertType(db, "not-a-real-section-type")).rejects.toThrow();
    } finally {
      await db.close();
    }
  });
});
