import { saveWaveCheckoutQuote } from "@/lib/payments/wave-checkout-quote";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getOrCreateDeveloperProfile, type DeveloperProfileRow } from "@/lib/create/aesthetics-marketplace";
import type { KebuCheckoutMethod } from "@/lib/payments/kebu-checkout";
import { buildLicenseSnapshot, type LicenseSnapshot } from "@/lib/studio/creative-asset-license";
import { creativePresetPayloadSchema, type CreativePresetPayload } from "@/lib/creative-core/creative-preset";
import { componentDraftSchema, type ComponentDraft } from "@/lib/kebu-code/components";
import { adTemplatePayloadSchema, type AdTemplatePayload } from "@/lib/studio/ad-concepts";

export { KEBU_CHECKOUT_METHODS, kebuCheckoutMethodsAvailable, type KebuCheckoutMethod } from "@/lib/payments/kebu-checkout";

export { getOrCreateDeveloperProfile, type DeveloperProfileRow };

export const CREATIVE_ASSETS_TABLE_MISSING =
  "Creative assets tables missing. Apply the studio_creative_assets_marketplace migration.";
export const CREATIVE_ASSETS_PAYLOAD_ROLLOUT_MISSING =
  "Motion-preset and component listings aren't enabled here yet. Apply supabase/rollouts/creative-assets-marketplace-payload-kinds.sql.";

export const CREATIVE_ASSET_KINDS = [
  "photo", "font", "pattern", "texture",
  "model", "environment", "animation", "transition", "template", "sticker", "effect",
  "motion_preset", "component", "ad_template",
] as const;
export type CreativeAssetKind = (typeof CREATIVE_ASSET_KINDS)[number];

/**
 * Kinds whose "file" is really a validated, structured JSON record, not a
 * downloadable URL — section G's "motion presets... custom components" plus
 * §4's "ad templates/creative resources are Assets, never Aesthetics".
 * `motion_preset` is exactly lib/creative-core/creative-preset.ts's
 * `CreativePresetPayload` (a saved Builder motion/interaction/parallax
 * combination); `component` is exactly lib/kebu-code/components.ts's
 * `ComponentDraft` (a reusable Kebu Code component template); `ad_template` is
 * exactly lib/studio/ad-concepts.ts's `AdTemplatePayload` (a saved Advertising &
 * Campaign Studio layout archetype + starter copy/colors). These are
 * self-publish, like every non-reviewed kind — a schema-validated payload
 * carries none of the broken/misleading-file risk REVIEWED_CREATIVE_ASSET_KINDS
 * exists for. Requires `supabase/rollouts/creative-assets-marketplace-payload-kinds.sql`
 * (prepared, not applied — see that file) for `payload`/nullable `file_url`
 * to exist at the database layer.
 */
export const PAYLOAD_CREATIVE_ASSET_KINDS = ["motion_preset", "component", "ad_template"] as const;
export type PayloadCreativeAssetKind = (typeof PAYLOAD_CREATIVE_ASSET_KINDS)[number];
export function isPayloadCreativeAssetKind(kind: string): kind is PayloadCreativeAssetKind {
  return (PAYLOAD_CREATIVE_ASSET_KINDS as readonly string[]).includes(kind);
}

function validatePayloadForKind(kind: PayloadCreativeAssetKind, payload: unknown): { ok: true; value: CreativePresetPayload | ComponentDraft | AdTemplatePayload } | { ok: false; error: string } {
  if (kind === "motion_preset") {
    const parsed = creativePresetPayloadSchema.safeParse(payload);
    return parsed.success ? { ok: true, value: parsed.data } : { ok: false, error: "This isn't a valid saved motion/interaction/parallax preset." };
  }
  if (kind === "ad_template") {
    const parsed = adTemplatePayloadSchema.safeParse(payload);
    return parsed.success ? { ok: true, value: parsed.data } : { ok: false, error: "This isn't a valid saved ad template." };
  }
  const parsed = componentDraftSchema.safeParse(payload);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, error: "This isn't a valid Kebu Code component template." };
}

/**
 * Kinds whose files carry more risk of being broken, oversized or misleading than a
 * photo/font/pattern/texture (a malformed 3D model, a template that silently fails to
 * open, an environment spec that doesn't render). These go through a real human
 * quality-review step (supabase/rollouts/creative-assets-marketplace-review.sql)
 * instead of instant self-publish. Every other kind keeps today's existing behavior
 * unchanged.
 */
export const REVIEWED_CREATIVE_ASSET_KINDS = ["model", "environment", "template"] as const;

export const CREATIVE_ASSET_LICENSE_TYPES = ["free-use", "attribution-required", "kebu-exclusive"] as const;
export type CreativeAssetLicenseType = (typeof CREATIVE_ASSET_LICENSE_TYPES)[number];

/**
 * Shallow, name-based sanity check for a kind's expected file shape — this is not a
 * substitute for the real byte-level validator (lib/create/glb-validate.ts for a GLB
 * model). It exists only to catch an obviously wrong file before it ever reaches a
 * human reviewer's queue. The actual, trusted GLB structural check already runs at
 * upload time in the Builder's own upload route (app/api/projects/[id]/assets/upload);
 * a model-kind asset is expected to reuse that same validated upload rather than have
 * this marketplace layer fetch and re-decode an arbitrary developer-submitted URL
 * itself, which would be a server-side request forgery risk this slice does not take on.
 */
export function creativeAssetFileUrlHint(kind: CreativeAssetKind, fileUrl: string): string | null {
  const lower = fileUrl.toLowerCase().split(/[?#]/)[0];
  const expected: Partial<Record<CreativeAssetKind, readonly string[]>> = {
    model: [".glb", ".gltf"],
    font: [".woff2", ".woff", ".ttf", ".otf"],
    photo: [".png", ".jpg", ".jpeg", ".webp"],
    texture: [".png", ".jpg", ".jpeg", ".webp"],
    sticker: [".png", ".svg"],
  };
  const extensions = expected[kind];
  if (!extensions) return null;
  if (extensions.some((ext) => lower.endsWith(ext))) return null;
  return `A ${kind} listing's file is usually one of: ${extensions.join(", ")}. Double-check the file before submitting.`;
}

function tableMissing(message: string | undefined): boolean {
  return Boolean(message?.includes("does not exist") || message?.includes("schema cache"));
}

/** price_cents here holds a raw XOF amount, matching the Sell page's own convention — not USD cents. */
function formatXof(amount: number): string {
  return `${Math.round(amount).toLocaleString()} XOF`;
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
}

export type CreativeAssetRow = {
  id: string;
  developer_id: string;
  slug: string;
  kind: CreativeAssetKind;
  name: string;
  description: string | null;
  category: string | null;
  tags: string[];
  /** Null only for PAYLOAD_CREATIVE_ASSET_KINDS (motion_preset/component) — see `payload` below. */
  file_url: string | null;
  preview_url: string | null;
  license_note: string;
  price_cents: number;
  acquire_count: number;
  status: "draft" | "pending_review" | "published" | "rejected" | "archived";
  created_at: string;
  updated_at: string;
  developer_name?: string;
  /**
   * Only populated by listPendingCreativeAssetReviews/the review functions below — the
   * base ASSET_COLUMNS list deliberately does not select these, so every existing read
   * path (listing/publishing a photo/font/pattern/texture) keeps working unchanged
   * whether or not supabase/rollouts/creative-assets-marketplace-review.sql has been
   * applied yet. Querying these columns before that rollout runs would 503 (the same
   * "apply the migration" path CREATIVE_ASSETS_TABLE_MISSING already uses for a missing
   * column, not only a missing table) — which is correct for the new reviewer queue,
   * but would be a real regression if it ever applied to the existing listing calls.
   */
  license_type?: CreativeAssetLicenseType;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  rejection_reason?: string | null;
  /**
   * Only populated by createCreativeAsset (for a payload kind) and
   * getOwnedCreativeAssetPayload below — same deliberate omission from the base
   * ASSET_COLUMNS list as license_type et al., so an un-rolled-out database never
   * sees this column name in an existing listing query.
   */
  payload?: unknown;
};

export type CreativeAssetLibraryRow = {
  id: string;
  owner_id: string;
  asset_id: string;
  status: "owned" | "pending" | "failed";
  created_at: string;
  /** Real license snapshot taken at acquisition — see lib/studio/creative-asset-license.ts.
   * Null for a row acquired before this column existed. */
  license_terms?: LicenseSnapshot | null;
};

const ASSET_COLUMNS =
  "id, developer_id, slug, kind, name, description, category, tags, file_url, preview_url, license_note, price_cents, acquire_count, status, created_at, updated_at";

export async function listPublishedCreativeAssets(
  supabase: SupabaseClient,
  opts?: { kind?: CreativeAssetKind; category?: string; query?: string },
): Promise<{ ok: true; items: CreativeAssetRow[] } | { ok: false; status: number; error: string }> {
  let q = supabase
    .from("marketplace_creative_assets")
    .select(`${ASSET_COLUMNS}, developer_profiles(display_name)`)
    .eq("status", "published")
    .order("updated_at", { ascending: false })
    .limit(200);

  if (opts?.kind) q = q.eq("kind", opts.kind);
  if (opts?.category) q = q.eq("category", opts.category);
  if (opts?.query) q = q.ilike("name", `%${opts.query}%`);

  const { data, error } = await q;

  if (error && tableMissing(error.message)) {
    return { ok: false, status: 503, error: CREATIVE_ASSETS_TABLE_MISSING };
  }
  if (error) {
    const retryBase = supabase
      .from("marketplace_creative_assets")
      .select(ASSET_COLUMNS)
      .eq("status", "published")
      .order("updated_at", { ascending: false })
      .limit(200);
    const retry = opts?.kind ? await retryBase.eq("kind", opts.kind) : await retryBase;
    if (retry.error && tableMissing(retry.error.message)) {
      return { ok: false, status: 503, error: CREATIVE_ASSETS_TABLE_MISSING };
    }
    if (retry.error) return { ok: false, status: 500, error: retry.error.message };
    return { ok: true, items: (retry.data ?? []) as CreativeAssetRow[] };
  }

  const items = (data ?? []).map((row) => {
    const r = row as CreativeAssetRow & {
      developer_profiles?: { display_name?: string } | { display_name?: string }[] | null;
    };
    const dp = r.developer_profiles;
    const name = Array.isArray(dp) ? dp[0]?.display_name : dp?.display_name;
    return { ...r, developer_name: name ?? undefined };
  });
  return { ok: true, items };
}

export async function listDeveloperCreativeAssets(
  supabase: SupabaseClient,
  userId: string,
): Promise<
  | { ok: true; items: CreativeAssetRow[]; profile: DeveloperProfileRow | null }
  | { ok: false; status: number; error: string }
> {
  const { data: profile, error: pErr } = await supabase
    .from("developer_profiles")
    .select("id, user_id, display_name, bio, website_url, status, created_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (pErr && tableMissing(pErr.message)) {
    return { ok: false, status: 503, error: CREATIVE_ASSETS_TABLE_MISSING };
  }
  if (pErr) return { ok: false, status: 500, error: pErr.message };
  if (!profile) return { ok: true, items: [], profile: null };

  const { data, error } = await supabase
    .from("marketplace_creative_assets")
    .select(ASSET_COLUMNS)
    .eq("developer_id", profile.id)
    .order("updated_at", { ascending: false });

  if (error) return { ok: false, status: 500, error: error.message };
  return { ok: true, items: (data ?? []) as CreativeAssetRow[], profile: profile as DeveloperProfileRow };
}

/**
 * Publish a photo / font / pattern / texture, free or paid. A paid listing
 * (priceCents > 0) is only accepted once the developer has a real payout
 * destination on file (lib/create/developer-payouts.ts) — checked here for
 * a clear error message, and enforced again at the database layer via RLS
 * (20261020040000_developer_payout_settings.sql) so this can't be bypassed.
 */
export async function createCreativeAsset(
  supabase: SupabaseClient,
  userId: string,
  input: {
    kind: CreativeAssetKind;
    name: string;
    description?: string;
    category?: string;
    tags?: string[];
    /** Required for every kind except PAYLOAD_CREATIVE_ASSET_KINDS. */
    fileUrl?: string;
    previewUrl?: string;
    licenseNote?: string;
    priceCents?: number;
    publish?: boolean;
    /** Required for, and only accepted for, PAYLOAD_CREATIVE_ASSET_KINDS — see validatePayloadForKind. */
    payload?: unknown;
  },
): Promise<{ ok: true; item: CreativeAssetRow; fileHint?: string } | { ok: false; status: number; error: string }> {
  const profileRes = await getOrCreateDeveloperProfile(supabase, userId, {
    displayName: input.name.slice(0, 40) || "Developer",
  });
  if (!profileRes.ok) return profileRes;
  if (profileRes.profile.status !== "approved") {
    return { ok: false, status: 403, error: "Your developer account is not approved to publish yet." };
  }

  const name = input.name.trim().slice(0, 80);
  if (!name) return { ok: false, status: 400, error: "Name is required." };

  let validatedPayload: CreativePresetPayload | ComponentDraft | AdTemplatePayload | undefined;
  if (isPayloadCreativeAssetKind(input.kind)) {
    if (input.fileUrl?.trim()) return { ok: false, status: 400, error: `A "${input.kind}" listing is a saved template, not a file — remove the file URL.` };
    if (input.payload === undefined) return { ok: false, status: 400, error: "This listing needs a saved template to publish." };
    const validated = validatePayloadForKind(input.kind, input.payload);
    if (!validated.ok) return { ok: false, status: 422, error: validated.error };
    validatedPayload = validated.value;
  } else {
    if (input.payload !== undefined) return { ok: false, status: 400, error: `A "${input.kind}" listing needs a file, not a saved template.` };
    if (!input.fileUrl?.trim()) return { ok: false, status: 400, error: "A file is required." };
  }
  // Equivalent to isPayloadCreativeAssetKind(input.kind) — recomputed as a plain
  // boolean (rather than called twice) so the narrowing above stays scoped to
  // where it's actually needed.
  const payloadKind = validatedPayload !== undefined;

  const priceCents = Math.max(0, Math.round(input.priceCents ?? 0));
  if (priceCents > 0) {
    const { getDeveloperPayoutSettings } = await import("@/lib/create/developer-payouts");
    const payout = await getDeveloperPayoutSettings(supabase, userId);
    if (!payout.ok) return { ok: false, status: payout.status, error: payout.error };
    if (!payout.settings?.complete) {
      return { ok: false, status: 400, error: "Set up your payout destination before publishing a paid asset." };
    }
  }

  const baseSlug = slugify(name) || `asset-${Date.now().toString(36)}`;
  const slug = `${baseSlug}-${Math.random().toString(36).slice(2, 8)}`;
  // Model/environment/template submissions go to a human reviewer instead of publishing
  // instantly — see REVIEWED_CREATIVE_ASSET_KINDS. Every other kind keeps today's
  // existing instant self-publish, unchanged. Payload kinds are schema-validated
  // structured data, not an arbitrary file — self-publish, same as photo/font/etc.
  const reviewed = (REVIEWED_CREATIVE_ASSET_KINDS as readonly string[]).includes(input.kind);
  const status = input.publish ? (reviewed ? "pending_review" : "published") : "draft";
  const fileHint = input.publish && !payloadKind ? creativeAssetFileUrlHint(input.kind, input.fileUrl!) : null;

  const { data, error } = await supabase
    .from("marketplace_creative_assets")
    .insert({
      developer_id: profileRes.profile.id,
      slug,
      kind: input.kind,
      name,
      description: input.description?.trim().slice(0, 500) || null,
      category: input.category?.trim().slice(0, 40) || input.kind,
      tags: (input.tags ?? []).map((t) => t.trim().toLowerCase()).filter(Boolean).slice(0, 20),
      file_url: payloadKind ? null : input.fileUrl!.trim(),
      payload: payloadKind ? validatedPayload : null,
      preview_url: input.previewUrl?.trim() || null,
      license_note: input.licenseNote?.trim().slice(0, 300) || "Free to use in your Kebu designs.",
      price_cents: priceCents,
      status,
    })
    .select(payloadKind ? `${ASSET_COLUMNS}, payload` : ASSET_COLUMNS)
    .single();

  if (error && tableMissing(error.message)) {
    return { ok: false, status: 503, error: payloadKind ? CREATIVE_ASSETS_PAYLOAD_ROLLOUT_MISSING : CREATIVE_ASSETS_TABLE_MISSING };
  }
  if (error || !data) {
    return { ok: false, status: 500, error: error?.message ?? "Could not publish this asset." };
  }
  return { ok: true, item: data as unknown as CreativeAssetRow, ...(fileHint ? { fileHint } : {}) };
}

export async function setCreativeAssetStatus(
  supabase: SupabaseClient,
  userId: string,
  assetId: string,
  status: "draft" | "published" | "archived",
): Promise<{ ok: true; status: "draft" | "pending_review" | "published" | "archived" } | { ok: false; status: number; error: string }> {
  const mine = await listDeveloperCreativeAssets(supabase, userId);
  if (!mine.ok) return mine;
  if (!mine.profile) return { ok: false, status: 403, error: "Create a developer account first." };
  const row = mine.items.find((i) => i.id === assetId);
  if (!row) return { ok: false, status: 404, error: "Asset not found." };

  // A model/environment/template listing can never go straight from here to 'published' —
  // that would let a developer self-approve their own submission and skip the reviewer
  // entirely (public.review_creative_asset is the only path that may set 'published' for
  // these kinds). Resubmitting instead routes back into the same review queue.
  const reviewed = (REVIEWED_CREATIVE_ASSET_KINDS as readonly string[]).includes(row.kind);
  const effectiveStatus = reviewed && status === "published" ? "pending_review" : status;

  const { error } = await supabase
    .from("marketplace_creative_assets")
    .update({ status: effectiveStatus })
    .eq("id", assetId);
  if (error) return { ok: false, status: 500, error: error.message };
  return { ok: true, status: effectiveStatus };
}

/** Free assets unlock immediately; priced ones start a real Joko checkout (mirrors acquireMarketplaceAesthetic). */
export async function acquireCreativeAsset(
  supabase: SupabaseClient,
  user: { id: string; email?: string | null },
  assetId: string,
  appUrl: string,
  method: KebuCheckoutMethod = "joko",
  checkoutAuthority?: SupabaseClient | null,
): Promise<
  | { ok: true; alreadyOwned: boolean; item?: { id: string; name: string; kind: CreativeAssetKind }; paymentUrl?: string; priceLabel?: string }
  | { ok: false; status: number; error: string }
> {
  const userId = user.id;
  const { data: asset, error: assetErr } = await supabase
    .from("marketplace_creative_assets")
    .select("id, name, kind, status, price_cents, acquire_count, license_note")
    .eq("id", assetId)
    .maybeSingle();
  if (assetErr && tableMissing(assetErr.message)) {
    return { ok: false, status: 503, error: CREATIVE_ASSETS_TABLE_MISSING };
  }
  if (assetErr) return { ok: false, status: 500, error: assetErr.message };
  if (!asset || asset.status !== "published") {
    return { ok: false, status: 404, error: "Asset not found." };
  }

  const { data: existing, error: existErr } = await supabase
    .from("creative_asset_library")
    .select("id")
    .eq("owner_id", userId)
    .eq("asset_id", assetId)
    .eq("status", "owned")
    .maybeSingle();
  if (existErr) return { ok: false, status: 500, error: existErr.message };
  if (existing) {
    return { ok: true, alreadyOwned: true, item: { id: asset.id, name: asset.name, kind: asset.kind } };
  }

  if (asset.price_cents <= 0) {
    const { error: insErr } = await supabase
      .from("creative_asset_library")
      .insert({ owner_id: userId, asset_id: assetId, status: "owned", license_terms: buildLicenseSnapshot(asset.license_note) });
    if (insErr) return { ok: false, status: 500, error: insErr.message };

    await supabase
      .from("marketplace_creative_assets")
      .update({ acquire_count: asset.acquire_count + 1 })
      .eq("id", assetId);

    if (asset.kind === "motion_preset") await copyAcquiredMotionPresetIntoLibrary(supabase, userId, assetId, asset.name);

    return { ok: true, alreadyOwned: false, item: { id: asset.id, name: asset.name, kind: asset.kind } };
  }

  if (!checkoutAuthority) return { ok: false, status: 503, error: "Secure checkout is unavailable. Please try again later." };
  const { startKebuCheckout } = await import("@/lib/payments/kebu-checkout");
  const reference = `kebu-ca-${assetId.slice(0, 8)}-${randomUUID()}`;

  const { data: pending, error: pendErr } = await checkoutAuthority
    .from("creative_asset_library")
    .insert({
      owner_id: userId,
      asset_id: assetId,
      status: "pending",
      amount_cents: asset.price_cents,
      provider: method,
      provider_reference: reference,
      license_terms: buildLicenseSnapshot(asset.license_note),
    })
    .select("id")
    .single();
  if (pendErr || !pending) return { ok: false, status: 500, error: pendErr?.message ?? "Could not start checkout." };

  const checkout = await startKebuCheckout({
    method,
    reference,
    amountMinor: asset.price_cents,
    currency: "XOF",
    description: `Kebu Studio creative asset — ${asset.name}`,
    customerEmail: user.email ?? undefined,
    returnUrl: `${appUrl}/studio/assets/marketplace?billing=success`,
    cancelUrl: `${appUrl}/studio/assets/marketplace?billing=cancelled`,
    webhookBaseUrl: appUrl,
    metadata: {
      kind: "creative_asset_purchase",
      library_id: pending.id,
      owner_id: userId,
      asset_id: assetId,
    },
  });

  if (!checkout.ok) {
    await checkoutAuthority.from("creative_asset_library").update({ status: "failed" }).eq("id", pending.id);
    return { ok: false, status: 503, error: checkout.error };
  }

  if (method==="wave") {
    const saved=await saveWaveCheckoutQuote(checkoutAuthority,{
      kind:"creative_asset_purchase",purchaseId:pending.id,reference,checkoutId:checkout.providerPaymentId??"",
      sourceAmountMinor:asset.price_cents,sourceCurrency:"XOF",settlement:checkout.settlement,
    });
    if (!saved.ok) return {ok:false,status:503,error:saved.error};
  } else {
    await checkoutAuthority.from("creative_asset_library").update({provider_payment_id:checkout.providerPaymentId??null}).eq("id",pending.id);
  }

  return { ok: true, alreadyOwned: false, paymentUrl: checkout.paymentUrl, priceLabel: formatXof(asset.price_cents) };
}

/** Called by whichever provider's webhook confirms payment (see lib/payments/mark-purchase-paid.ts). */
export async function markCreativeAssetPurchasePaid(
  supabase: SupabaseClient,
  reference: string,
  paymentId: string | null,
  provider?: string | null,
): Promise<{ ok: true; libraryId: string; assetId: string | null } | { ok: false; error: string }> {
  const { data: row } = await supabase
    .from("creative_asset_library")
    .select("id, asset_id, status")
    .eq("provider_reference", reference)
    .maybeSingle();

  if (!row) return { ok: false, error: "Creative asset purchase not found." };

  await supabase
    .from("creative_asset_library")
    .update({ status: "owned", provider_payment_id: paymentId ?? row.id, ...(provider ? { provider } : {}) })
    .eq("id", row.id);

  if (row.asset_id) {
    const { data: asset } = await supabase
      .from("marketplace_creative_assets")
      .select("acquire_count, kind")
      .eq("id", row.asset_id)
      .maybeSingle();
    if (asset) {
      await supabase
        .from("marketplace_creative_assets")
        .update({ acquire_count: asset.acquire_count + 1 })
        .eq("id", row.asset_id);
      // Find the actual buyer id from the library row we just confirmed, not the
      // listing's own developer — a seller never ends up as the buyer here.
      const { data: library } = await supabase.from("creative_asset_library").select("owner_id").eq("id", row.id).maybeSingle();
      if (asset.kind === "motion_preset" && library?.owner_id) {
        await copyAcquiredMotionPresetIntoLibrary(supabase, library.owner_id, row.asset_id, "Acquired preset");
      }
    }
  }

  return { ok: true, libraryId: row.id, assetId: row.asset_id };
}

export async function listMyCreativeAssetLibrary(
  supabase: SupabaseClient,
  userId: string,
): Promise<
  | { ok: true; items: (CreativeAssetLibraryRow & { asset: CreativeAssetRow | null })[] }
  | { ok: false; status: number; error: string }
> {
  const { data, error } = await supabase
    .from("creative_asset_library")
    .select(`id, owner_id, asset_id, status, created_at, license_terms, marketplace_creative_assets(${ASSET_COLUMNS})`)
    .eq("owner_id", userId)
    .eq("status", "owned")
    .order("created_at", { ascending: false });

  if (error && tableMissing(error.message)) {
    return { ok: false, status: 503, error: CREATIVE_ASSETS_TABLE_MISSING };
  }
  if (error) return { ok: false, status: 500, error: error.message };

  const items = (data ?? []).map((row) => {
    const r = row as CreativeAssetLibraryRow & { marketplace_creative_assets?: CreativeAssetRow | CreativeAssetRow[] | null };
    const asset = Array.isArray(r.marketplace_creative_assets) ? r.marketplace_creative_assets[0] : r.marketplace_creative_assets;
    return { id: r.id, owner_id: r.owner_id, asset_id: r.asset_id, status: r.status, created_at: r.created_at, license_terms: r.license_terms ?? null, asset: asset ?? null };
  });
  return { ok: true, items };
}

const ROLLOUT_NOT_APPLIED_ERROR =
  "The creative-assets quality-review rollout hasn't been applied yet (supabase/rollouts/creative-assets-marketplace-review.sql). Nothing to review.";

/**
 * The reviewer's queue (public.review_creative_asset's companion read). Calling
 * `select public.list_pending_creative_asset_reviews()` directly would return a bare
 * rowset without our own column list/error handling, so this selects the function's
 * result the same way any other table-returning RPC is read in this codebase.
 */
export async function listPendingCreativeAssetReviews(
  supabase: SupabaseClient,
): Promise<{ ok: true; items: CreativeAssetRow[] } | { ok: false; status: number; error: string }> {
  const { data, error } = await supabase.rpc("list_pending_creative_asset_reviews");
  if (error) {
    if (tableMissing(error.message) || /list_pending_creative_asset_reviews/.test(error.message ?? "")) {
      return { ok: false, status: 503, error: ROLLOUT_NOT_APPLIED_ERROR };
    }
    return { ok: false, status: 500, error: error.message };
  }
  return { ok: true, items: (data ?? []) as CreativeAssetRow[] };
}

/**
 * Approve or reject a pending_review submission. Authorization is enforced inside the
 * database function itself (private.is_creative_asset_reviewer), not just here — this
 * wrapper only shapes the error for the route, it is not the security boundary.
 */
export async function reviewCreativeAsset(
  supabase: SupabaseClient,
  assetId: string,
  action: "approve" | "reject",
  reason?: string,
): Promise<{ ok: true; item: CreativeAssetRow } | { ok: false; status: number; error: string }> {
  const { data, error } = await supabase.rpc("review_creative_asset", {
    p_id: assetId,
    p_action: action,
    p_reason: reason?.trim() || null,
  });
  if (error) {
    if (tableMissing(error.message) || /review_creative_asset/.test(error.message ?? "")) {
      return { ok: false, status: 503, error: ROLLOUT_NOT_APPLIED_ERROR };
    }
    if (error.code === "42501") return { ok: false, status: 403, error: "You're not authorized to review creative assets." };
    if (error.code === "40001") return { ok: false, status: 409, error: "Only a submission awaiting review can be reviewed." };
    return { ok: false, status: 400, error: error.message };
  }
  return { ok: true, item: data as CreativeAssetRow };
}

/**
 * A motion-preset acquisition's real consumption path: copy the payload straight
 * into the buyer's own private creative_presets library (the exact table
 * lib/creative-core/creative-preset.ts and the Builder preset-apply UI already
 * read from), so it shows up and is immediately applicable with zero new UI.
 * Best-effort: ownership itself is already recorded in creative_asset_library
 * by the caller regardless of whether this convenience copy succeeds.
 */
async function copyAcquiredMotionPresetIntoLibrary(supabase: SupabaseClient, buyerId: string, assetId: string, fallbackName: string): Promise<void> {
  const { data, error } = await supabase.from("marketplace_creative_assets").select(`${ASSET_COLUMNS}, payload`).eq("id", assetId).maybeSingle();
  if (error || !data) return;
  const parsed = creativePresetPayloadSchema.safeParse((data as { payload?: unknown }).payload);
  if (!parsed.success) return;
  await supabase.from("creative_presets").insert({
    owner_id: buyerId,
    name: parsed.data.name || fallbackName,
    source_type: parsed.data.sourceType,
    payload: parsed.data,
  });
}

/**
 * A component acquisition's real consumption path: given an asset the caller
 * genuinely owns (checked here, not trusted from the caller), return its
 * validated template so it can be added into one of the caller's own Kebu
 * Code projects. Unlike motion presets, a component has no single private
 * destination table to auto-copy into — the caller (app/api/code's
 * addComponentFromMarketplace action) picks which project it goes into.
 */
export async function getOwnedCreativeAssetPayload(
  supabase: SupabaseClient,
  userId: string,
  assetId: string,
  kind: PayloadCreativeAssetKind,
): Promise<{ ok: true; name: string; payload: CreativePresetPayload | ComponentDraft | AdTemplatePayload } | { ok: false; status: number; error: string }> {
  const { data: owned, error: ownedErr } = await supabase
    .from("creative_asset_library")
    .select("id")
    .eq("owner_id", userId)
    .eq("asset_id", assetId)
    .eq("status", "owned")
    .maybeSingle();
  if (ownedErr) return { ok: false, status: 500, error: ownedErr.message };
  if (!owned) return { ok: false, status: 403, error: "You don't own this marketplace listing." };

  const { data, error } = await supabase.from("marketplace_creative_assets").select(`${ASSET_COLUMNS}, payload`).eq("id", assetId).maybeSingle();
  if (error && tableMissing(error.message)) return { ok: false, status: 503, error: CREATIVE_ASSETS_PAYLOAD_ROLLOUT_MISSING };
  if (error || !data) return { ok: false, status: 404, error: "Listing not found." };
  const row = data as CreativeAssetRow;
  if (row.kind !== kind) return { ok: false, status: 400, error: `This listing is a "${row.kind}" asset, not a "${kind}".` };
  const validated = validatePayloadForKind(kind, row.payload);
  if (!validated.ok) return { ok: false, status: 500, error: "This listing's saved template is invalid." };
  return { ok: true, name: row.name, payload: validated.value };
}

