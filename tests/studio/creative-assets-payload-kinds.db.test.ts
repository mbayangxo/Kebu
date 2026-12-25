/**
 * Real local-Postgres regression test for
 * supabase/rollouts/creative-assets-marketplace-payload-kinds.sql — the
 * motion_preset/component payload-asset extension to the Creative Assets
 * Marketplace (section G). Same disposable-database convention as
 * tests/studio/creative-assets-review.db.test.ts; self-skips without a
 * reachable local Postgres (LOCAL_PG_TEST_URL, default
 * postgres://postgres:localtest@127.0.0.1:5432/postgres).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  type Db,
  applyCreativeAssetsPayloadRollout,
  createCreativeAssetsPayloadTestDb,
  dropCreativeAssetsPayloadTestDb,
  isLocalPgReachable,
} from "./db/creative-assets-payload-local-pg";

let db: Db | null = null;
const developerUser = "00000000-0000-4000-8000-000000000002";
let developerProfileId: string;

describe("Creative Assets Marketplace — payload-kinds rollout (motion_preset/component)", () => {
  beforeAll(async () => {
    if (!(await isLocalPgReachable())) return;
    db = await createCreativeAssetsPayloadTestDb();
    await applyCreativeAssetsPayloadRollout(db);
  });
  afterAll(async () => {
    if (db) await dropCreativeAssetsPayloadTestDb(db);
  });
  beforeEach(async (ctx) => {
    if (!db) {
      ctx.skip();
      return;
    }
    await db.pool.query(`TRUNCATE public.marketplace_creative_assets, public.developer_profiles, auth.users CASCADE`);
    await db.pool.query(`INSERT INTO auth.users (id) VALUES ($1)`, [developerUser]);
    const dev = await db.pool.query(
      `INSERT INTO public.developer_profiles (user_id, display_name, status) VALUES ($1,'A Developer','approved') RETURNING id`,
      [developerUser],
    );
    developerProfileId = dev.rows[0].id;
  });

  function insert(overrides: Record<string, unknown>) {
    const base: Record<string, unknown> = {
      developer_id: developerProfileId,
      slug: `probe-${Math.random().toString(36).slice(2, 10)}`,
      name: "Probe listing",
      ...overrides,
    };
    const columns = Object.keys(base);
    const values = Object.values(base);
    const placeholders = columns.map((_, i) => `$${i + 1}`);
    return db!.pool.query(
      `INSERT INTO public.marketplace_creative_assets (${columns.join(",")}) VALUES (${placeholders.join(",")}) RETURNING kind, file_url, payload`,
      values,
    );
  }

  it("still accepts an ordinary file-based listing exactly as before (file_url set, payload null)", async () => {
    const result = await insert({ kind: "photo", file_url: "https://example.test/a.png" });
    expect(result.rows[0]).toMatchObject({ kind: "photo", file_url: "https://example.test/a.png", payload: null });
  });

  it("accepts a motion_preset listing with a real payload and no file_url", async () => {
    const preset = { version: 1, name: "Pop in", sourceType: "image", motion: { preset: "fade_up" } };
    const result = await insert({ kind: "motion_preset", payload: JSON.stringify(preset) });
    expect(result.rows[0].file_url).toBeNull();
    expect(result.rows[0].payload).toMatchObject({ name: "Pop in" });
  });

  it("accepts a component listing with a real payload and no file_url", async () => {
    const draft = { name: "CTA button", html: "<a href=\"{{href}}\">{{label}}</a>", css: "", props: [] };
    const result = await insert({ kind: "component", payload: JSON.stringify(draft) });
    expect(result.rows[0].payload).toMatchObject({ name: "CTA button" });
  });

  it("accepts an ad_template listing with a real payload and no file_url", async () => {
    const template = { version: 1, name: "Hero launch", format: "static", archetype: "full_bleed_hero", suggestedCopy: { headline: "Glow starts here" }, suggestedColors: { background: "#0F0D33", accent: "#E05A2B" } };
    const result = await insert({ kind: "ad_template", payload: JSON.stringify(template) });
    expect(result.rows[0].file_url).toBeNull();
    expect(result.rows[0].payload).toMatchObject({ archetype: "full_bleed_hero" });
  });

  it("rejects a row with BOTH file_url and payload set", async () => {
    await expect(
      insert({ kind: "motion_preset", file_url: "https://example.test/a.png", payload: JSON.stringify({ a: 1 }) }),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("rejects a row with NEITHER file_url nor payload set", async () => {
    await expect(insert({ kind: "motion_preset" })).rejects.toMatchObject({ code: "23514" });
  });

  it("still rejects a kind outside the real (now 14-value) vocabulary", async () => {
    await expect(insert({ kind: "not_a_real_kind", payload: JSON.stringify({ a: 1 }) })).rejects.toMatchObject({ code: "23514" });
  });

  it("accepts every kind the rollout's own constraint restates, including the original four and the review rollout's seven", async () => {
    const fileKinds = ["photo", "font", "pattern", "texture", "model", "environment", "animation", "transition", "template", "sticker", "effect"];
    for (const kind of fileKinds) {
      const result = await insert({ kind, file_url: "https://example.test/a" });
      expect(result.rows[0].kind).toBe(kind);
    }
  });

  it("a file_url-less insert of an old-style (file-based) kind still fails under the new shape check", async () => {
    await expect(insert({ kind: "photo" })).rejects.toMatchObject({ code: "23514" });
  });
});
