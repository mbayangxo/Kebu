/**
 * Acceptance test H6: "a reusable custom interaction saved and applied to
 * another project." Exercises the real chain end to end, in real sequence
 * (each step's effect is genuinely read by the next, through one shared
 * in-memory fake table store — not independently canned per-step mocks):
 *
 *   developer A saves a motion/interaction preset on one element
 *     -> publishes it to the Asset Marketplace (section G, §32)
 *     -> developer B (a different user, standing in for "another project")
 *        acquires it
 *     -> it lands in B's own real creative_presets library (zero new code —
 *        the exact table/shape Builder's KcdCreativePresetControls already
 *        reads from)
 *     -> B applies it to a DIFFERENT element than the one it was extracted
 *        from, through the exact same op pipeline a manual inspector edit
 *        would use.
 *
 * This is library-level sequential integration evidence (the real
 * createCreativeAsset/setCreativeAssetStatus/acquireCreativeAsset/
 * extractCreativePreset/applyCreativePresetOps functions, called in the
 * real order, against one shared fake store) — not a two-browser-session
 * Playwright demonstration, which is not attempted here.
 */
import { describe, expect, it } from "vitest";
import { createCreativeAsset, setCreativeAssetStatus, acquireCreativeAsset } from "@/lib/studio/creative-assets-marketplace";
import { extractCreativePreset, applyCreativePresetOps } from "@/lib/creative-core/creative-preset";
import type { KcdNode } from "@/lib/creative-core/model";

type Row = Record<string, unknown>;

/** A tiny, generic in-memory stand-in for the Supabase tables this chain touches. */
function makeFakeDb() {
  const tables: Record<string, Row[]> = { developer_profiles: [], marketplace_creative_assets: [], creative_asset_library: [], creative_presets: [] };
  let autoId = 1;
  const newId = () => `id-${autoId++}`;

  function builder(table: string) {
    const filters: Array<[string, unknown]> = [];
    const rows = () => tables[table]!.filter((r) => filters.every(([k, v]) => r[k] === v));
    const self: Record<string, unknown> = {
      select: () => self,
      eq: (k: string, v: unknown) => { filters.push([k, v]); return self; },
      order: () => self,
      insert: (row: Row) => {
        const withId = { id: row.id ?? newId(), acquire_count: 0, price_cents: 0, status: "draft", ...row };
        tables[table]!.push(withId);
        return { ...self, _inserted: withId, select: () => ({ ...self, single: () => Promise.resolve({ data: withId, error: null }), maybeSingle: () => Promise.resolve({ data: withId, error: null }) }) };
      },
      update: (patch: Row) => {
        const matches = rows();
        matches.forEach((r) => Object.assign(r, patch));
        return { ...self, select: () => ({ ...self, maybeSingle: () => Promise.resolve({ data: matches[0] ?? null, error: null }), single: () => Promise.resolve({ data: matches[0] ?? null, error: null }) }) };
      },
      maybeSingle: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
      single: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
      // Supabase's own query builder is itself thenable — `await supabase.from(...).select(...).eq(...)`
      // (no terminal maybeSingle/single) resolves to {data: <array>, error}. Mirrored here so a plain
      // list query (e.g. listDeveloperCreativeAssets' second query) resolves for real too.
      then: (resolve: (value: { data: Row[]; error: null }) => void) => resolve({ data: rows(), error: null }),
    };
    return self;
  }

  return {
    from: (table: string) => builder(table),
    tables,
  } as unknown as import("@supabase/supabase-js").SupabaseClient & { tables: Record<string, Row[]> };
}

describe("H6 acceptance: reusable custom interaction, saved and applied to another project", () => {
  it("a preset saved on developer A's element is published, acquired by developer B, and applied to a different element", async () => {
    const db = makeFakeDb();
    const devA = "dev-a";
    const devB = "dev-b";

    // Developer A's own element already has a real motion + interaction set
    // (exactly the shape the Builder inspector itself would have produced).
    const sourceNode: KcdNode = {
      id: "node-a-hero-image",
      type: "image",
      motion: { version: 1, preset: "rise", trigger: "enter", duration: 600, delay: 0, distance: 24, easing: "ease-out", enabled: true },
      interaction: { version: 1, effect: "lift", duration: 180, easing: "ease-out" },
    } as unknown as KcdNode;

    // Step 1: A extracts their element's own real settings as a named preset
    // (the exact function Builder's "Save this element's..." button calls).
    const extracted = extractCreativePreset(sourceNode, "Drift and lift");
    expect(extracted.ok).toBe(true);
    if (!extracted.ok) return;

    // Step 2: A sets up a developer profile and publishes it to the marketplace.
    db.tables.developer_profiles.push({ id: "profile-a", user_id: devA, status: "approved" });
    const published = await createCreativeAsset(db, devA, {
      kind: "motion_preset",
      name: "Drift and lift",
      payload: extracted.preset,
      publish: true,
    });
    expect(published.ok).toBe(true);
    if (!published.ok) return;
    expect(published.item.status).toBe("published");
    expect(published.item.file_url).toBeNull();

    // Step 3 (sanity: a developer can still unpublish/republish through the
    // real status path without this chain breaking).
    const restatus = await setCreativeAssetStatus(db, devA, published.item.id, "published");
    expect(restatus.ok).toBe(true);

    // Step 4: developer B — standing in for "another project," genuinely a
    // different owner_id throughout — acquires the free listing.
    const acquired = await acquireCreativeAsset(db, { id: devB }, published.item.id, "https://kebu.test");
    expect(acquired.ok).toBe(true);
    if (!acquired.ok) return;
    expect(acquired.alreadyOwned).toBe(false);

    // Step 5: it genuinely landed in B's own real creative_presets rows —
    // the exact table Builder's KcdCreativePresetControls already reads
    // from via GET /api/create/presets — with zero new Builder-side code.
    const bOwnPresets = db.tables.creative_presets.filter((r) => r.owner_id === devB);
    expect(bOwnPresets).toHaveLength(1);
    expect(bOwnPresets[0]!.name).toBe("Drift and lift");
    // Never under developer A's own id — a real, separate ownership row.
    expect(db.tables.creative_presets.some((r) => r.owner_id === devA)).toBe(false);

    // Step 6: B applies it to a DIFFERENT element, in a different project,
    // through the exact same op pipeline a manual inspector edit would
    // produce — proving reuse, not a copy-paste of the original node.
    const targetNode: KcdNode = { id: "node-b-unrelated-card", type: "group" } as unknown as KcdNode;
    const applied = applyCreativePresetOps(targetNode, bOwnPresets[0]!.payload as never);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(applied.ops).toEqual([
      { op: "setMotion", id: "node-b-unrelated-card", value: { version: 1, preset: "rise", trigger: "enter", duration: 600, delay: 0, distance: 24, easing: "ease-out", enabled: true } },
      { op: "setInteraction", id: "node-b-unrelated-card", value: { version: 1, effect: "lift", duration: 180, easing: "ease-out" } },
    ]);
    // The target node's own id is what the ops touch — never the source node's.
    expect(applied.ops.every((op) => "id" in op && op.id === "node-b-unrelated-card")).toBe(true);
  });
});
