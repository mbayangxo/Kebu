import { describe, expect, it, vi } from "vitest";
import {
  createCreativeAsset,
  getOwnedCreativeAssetPayload,
  acquireCreativeAsset,
  isPayloadCreativeAssetKind,
  PAYLOAD_CREATIVE_ASSET_KINDS,
} from "@/lib/studio/creative-assets-marketplace";

const devUserId = "11111111-1111-4111-8111-111111111111";
const devProfileId = "22222222-2222-4222-8222-222222222222";
const assetId = "33333333-3333-4333-8333-333333333333";
const buyerId = "44444444-4444-4444-8444-444444444444";

const devProfileRow = { id: devProfileId, user_id: devUserId, display_name: "Dev", bio: null, website_url: null, status: "approved", created_at: "2026-12-24T00:00:00Z" };

const motionPreset = { version: 1 as const, name: "Pop in", sourceType: "image", motion: { preset: "fade_up", durationMs: 600, delayMs: 0 } };
const componentDraft = { name: "CTA button", html: '<a href="{{href}}">{{label}}</a>', css: "", props: [{ key: "href", label: "Link", type: "url" as const, default: "#" }, { key: "label", label: "Label", type: "text" as const, default: "Go" }] };
const adTemplate = { version: 1 as const, name: "Hero launch", format: "static" as const, archetype: "full_bleed_hero" as const, suggestedCopy: { headline: "Glow starts here", cta: "Shop now" }, suggestedColors: { background: "#0F0D33", accent: "#E05A2B" } };

/** Minimal chainable Supabase-shaped mock. Each table name routes to its own queued responses. */
function makeSupabase(responses: Record<string, Array<{ data: unknown; error: unknown }>>) {
  const cursors: Record<string, number> = {};
  function chainFor(table: string) {
    const builder: Record<string, unknown> = {};
    const self = () => builder;
    builder.select = vi.fn(self);
    builder.eq = vi.fn(self);
    builder.order = vi.fn(self);
    builder.insert = vi.fn(self);
    builder.update = vi.fn(self);
    const resolve = () => {
      const queue = responses[table] ?? [];
      const i = cursors[table] ?? 0;
      cursors[table] = i + 1;
      return queue[i] ?? { data: null, error: null };
    };
    builder.maybeSingle = vi.fn(() => Promise.resolve(resolve()));
    builder.single = vi.fn(() => Promise.resolve(resolve()));
    return builder;
  }
  return { from: vi.fn((table: string) => chainFor(table)) } as unknown as import("@supabase/supabase-js").SupabaseClient;
}

describe("PAYLOAD_CREATIVE_ASSET_KINDS", () => {
  it("is exactly motion_preset, component and ad_template", () => {
    expect(PAYLOAD_CREATIVE_ASSET_KINDS).toEqual(["motion_preset", "component", "ad_template"]);
    expect(isPayloadCreativeAssetKind("motion_preset")).toBe(true);
    expect(isPayloadCreativeAssetKind("component")).toBe(true);
    expect(isPayloadCreativeAssetKind("ad_template")).toBe(true);
    expect(isPayloadCreativeAssetKind("photo")).toBe(false);
  });
});

describe("createCreativeAsset — payload kinds", () => {
  it("publishes a real motion_preset payload, storing it (not a file_url)", async () => {
    const supabase = makeSupabase({
      developer_profiles: [{ data: devProfileRow, error: null }],
      marketplace_creative_assets: [{ data: { id: assetId, kind: "motion_preset", name: "Pop in", payload: motionPreset, file_url: null }, error: null }],
    });
    const result = await createCreativeAsset(supabase, devUserId, { kind: "motion_preset", name: "Pop in", payload: motionPreset, publish: true });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.item.file_url).toBeNull();
  });

  it("rejects a motion_preset publish with no payload", async () => {
    const supabase = makeSupabase({ developer_profiles: [{ data: devProfileRow, error: null }] });
    const result = await createCreativeAsset(supabase, devUserId, { kind: "motion_preset", name: "Pop in", publish: true });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(400);
  });

  it("rejects a motion_preset publish that also sends a fileUrl", async () => {
    const supabase = makeSupabase({ developer_profiles: [{ data: devProfileRow, error: null }] });
    const result = await createCreativeAsset(supabase, devUserId, { kind: "motion_preset", name: "Pop in", fileUrl: "https://example.test/x", payload: motionPreset, publish: true });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(400);
  });

  it("rejects an invalid motion_preset payload (fails creativePresetPayloadSchema) before ever reaching the database", async () => {
    const supabase = makeSupabase({ developer_profiles: [{ data: devProfileRow, error: null }] });
    const result = await createCreativeAsset(supabase, devUserId, { kind: "motion_preset", name: "Broken", payload: { version: 1, name: "Broken" /* no motion/interaction/parallax */ }, publish: true });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(422);
  });

  it("publishes a real component template, re-validated against componentDraftSchema", async () => {
    const supabase = makeSupabase({
      developer_profiles: [{ data: devProfileRow, error: null }],
      marketplace_creative_assets: [{ data: { id: assetId, kind: "component", name: "CTA button", payload: componentDraft, file_url: null }, error: null }],
    });
    const result = await createCreativeAsset(supabase, devUserId, { kind: "component", name: "CTA button", payload: componentDraft, publish: true });
    expect(result.ok).toBe(true);
  });

  it("rejects a component template whose html uses an undeclared property", async () => {
    const supabase = makeSupabase({ developer_profiles: [{ data: devProfileRow, error: null }] });
    const badDraft = { name: "Broken", html: "<p>{{typo}}</p>", css: "", props: [] };
    const result = await createCreativeAsset(supabase, devUserId, { kind: "component", name: "Broken", payload: badDraft, publish: true });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(422);
  });

  it("publishes a real ad_template payload, re-validated against adTemplatePayloadSchema", async () => {
    const supabase = makeSupabase({
      developer_profiles: [{ data: devProfileRow, error: null }],
      marketplace_creative_assets: [{ data: { id: assetId, kind: "ad_template", name: "Hero launch", payload: adTemplate, file_url: null }, error: null }],
    });
    const result = await createCreativeAsset(supabase, devUserId, { kind: "ad_template", name: "Hero launch", payload: adTemplate, publish: true });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.item.file_url).toBeNull();
  });

  it("rejects an ad_template payload with an unrecognized archetype before ever reaching the database", async () => {
    const supabase = makeSupabase({ developer_profiles: [{ data: devProfileRow, error: null }] });
    const result = await createCreativeAsset(supabase, devUserId, { kind: "ad_template", name: "Broken", payload: { ...adTemplate, archetype: "not_a_real_archetype" }, publish: true });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(422);
  });

  it("rejects an ad_template publish that also sends a fileUrl", async () => {
    const supabase = makeSupabase({ developer_profiles: [{ data: devProfileRow, error: null }] });
    const result = await createCreativeAsset(supabase, devUserId, { kind: "ad_template", name: "Hero launch", fileUrl: "https://example.test/x", payload: adTemplate, publish: true });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(400);
  });

  it("still requires fileUrl, and rejects a stray payload, for an ordinary file-based kind", async () => {
    const supabase = makeSupabase({ developer_profiles: [{ data: devProfileRow, error: null }] });
    const noFile = await createCreativeAsset(supabase, devUserId, { kind: "photo", name: "A photo", publish: true });
    expect(noFile.ok).toBe(false);
    const strayPayload = await createCreativeAsset(supabase, devUserId, { kind: "photo", name: "A photo", fileUrl: "https://example.test/a.png", payload: { a: 1 }, publish: true });
    expect(strayPayload.ok).toBe(false);
  });
});

describe("getOwnedCreativeAssetPayload", () => {
  it("returns the validated payload when the caller genuinely owns the asset", async () => {
    const supabase = makeSupabase({
      creative_asset_library: [{ data: { id: "lib1" }, error: null }],
      marketplace_creative_assets: [{ data: { id: assetId, kind: "component", name: "CTA button", payload: componentDraft }, error: null }],
    });
    const result = await getOwnedCreativeAssetPayload(supabase, buyerId, assetId, "component");
    expect(result.ok).toBe(true);
    if (result.ok) expect((result.payload as typeof componentDraft).name).toBe("CTA button");
  });

  it("refuses when the caller does not own the asset — never trusts a client-supplied ownership claim", async () => {
    const supabase = makeSupabase({ creative_asset_library: [{ data: null, error: null }] });
    const result = await getOwnedCreativeAssetPayload(supabase, buyerId, assetId, "component");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(403);
  });

  it("refuses when the owned asset's real kind doesn't match what the caller asked for", async () => {
    const supabase = makeSupabase({
      creative_asset_library: [{ data: { id: "lib1" }, error: null }],
      marketplace_creative_assets: [{ data: { id: assetId, kind: "motion_preset", name: "Pop in", payload: motionPreset }, error: null }],
    });
    const result = await getOwnedCreativeAssetPayload(supabase, buyerId, assetId, "component");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(400);
  });

  it("returns a validated ad_template payload for the caller's own apply-this-template flow", async () => {
    const supabase = makeSupabase({
      creative_asset_library: [{ data: { id: "lib1" }, error: null }],
      marketplace_creative_assets: [{ data: { id: assetId, kind: "ad_template", name: "Hero launch", payload: adTemplate }, error: null }],
    });
    const result = await getOwnedCreativeAssetPayload(supabase, buyerId, assetId, "ad_template");
    expect(result.ok).toBe(true);
    if (result.ok) expect((result.payload as typeof adTemplate).archetype).toBe("full_bleed_hero");
  });
});

describe("acquireCreativeAsset — motion_preset auto-copy into the buyer's own private presets library", () => {
  it("copies a free motion_preset's payload into creative_presets on acquire, under the buyer's own id", async () => {
    const insertedInto: string[] = [];
    const supabase = {
      from: vi.fn((table: string) => {
        insertedInto.push(table);
        const builder: Record<string, unknown> = {};
        const self = () => builder;
        builder.select = vi.fn(self);
        builder.eq = vi.fn(self);
        builder.insert = vi.fn((row: unknown) => {
          (builder as { _inserted?: unknown })._inserted = row;
          return self();
        });
        builder.update = vi.fn(self);
        if (table === "marketplace_creative_assets") {
          builder.maybeSingle = vi.fn().mockResolvedValue({ data: { id: assetId, name: "Pop in", kind: "motion_preset", status: "published", price_cents: 0, acquire_count: 0, license_note: "For use in Kebu designs", payload: motionPreset }, error: null });
        } else if (table === "creative_asset_library") {
          builder.maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null }); // not already owned
        }
        return builder;
      }),
    } as unknown as import("@supabase/supabase-js").SupabaseClient;

    const result = await acquireCreativeAsset(supabase, { id: buyerId }, assetId, "https://kebu.test");
    expect(result.ok).toBe(true);
    expect(insertedInto).toContain("creative_presets");
  });
});
