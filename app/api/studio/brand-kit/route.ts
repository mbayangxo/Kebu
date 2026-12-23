import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { BRAND_KIT_SELECT, brandKitSchema } from "@/lib/studio/brand-kit";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { builderRateLimit } from "@/lib/api-guard";
import {
  canCreateBusinessBrandKit,
  canEditBusinessBrandKit,
  roleCanManageBrandKitEditors,
} from "@/lib/studio/brand-kit-permissions";

export const dynamic = "force-dynamic";

async function clearDefault(supabase:SupabaseClient,userId:string,businessId:string|null,except?:string){let q=supabase.from("business_brand_kits").update({is_default:false}).eq("is_default",true);q=businessId?q.eq("business_id",businessId):q.is("business_id",null).eq("owner_id",userId);if(except)q=q.neq("id",except);const{error}=await q;if(error)throw error}



export async function GET(req: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;

  const url = new URL(req.url);
  const requestedBusinessId = url.searchParams.get("businessId");
  const workspace = await loadActiveWorkspaceScope(supabase, user.id);
  if (requestedBusinessId && requestedBusinessId !== workspace.activeBusinessId) {
    return NextResponse.json({ error: "Switch to the Kebu space that owns this brand kit." }, { status: 409 });
  }

  let query = supabase
    .from("business_brand_kits")
    .select(BRAND_KIT_SELECT)
    .order("updated_at", { ascending: false });

  query = workspace.activeBusinessId
    ? query.eq("business_id", workspace.activeBusinessId)
    : query.is("business_id", null).eq("owner_id", user.id);

  const { data: kits, error } = await query;

  if (error) {
    return NextResponse.json(
      { error: error.message?.includes("does not exist") ? "Apply migration 064." : "Could not load brand kit." },
      { status: 500 },
    );
  }

  // Personal workspace: everything here belongs to this user, so they can
  // always edit it. Business workspace: the grant (not just role) is
  // business-wide, not per-kit, so the same check that gates creating a new
  // kit also correctly answers "show write controls at all" here.
  const canEdit = await canCreateBusinessBrandKit(supabase, {
    userId: user.id,
    businessId: workspace.activeBusinessId,
    callerRole: workspace.role,
  });
  const canManageEditors = Boolean(workspace.activeBusinessId) && roleCanManageBrandKitEditors(workspace.role);

  return NextResponse.json({ kits: kits ?? [], canEdit, canManageEditors, role: workspace.role });
}

export async function POST(req: Request) {
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;
  const limited = builderRateLimit(req);
  if (limited) return limited;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const workspace = await loadActiveWorkspaceScope(supabase, user.id);
  const parsed = brandKitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input.", issues: parsed.error.flatten() }, { status: 400 });
  }
  if ((parsed.data.businessId ?? null) !== workspace.activeBusinessId) {
    return NextResponse.json({ error: "Brand kit must be saved inside the active Kebu space." }, { status: 409 });
  }

  const allowedToCreate = await canCreateBusinessBrandKit(supabase, {
    userId: user.id,
    businessId: workspace.activeBusinessId,
    callerRole: workspace.role,
  });
  if (!allowedToCreate) {
    return NextResponse.json(
      { error: "Only the business owner, an administrator, a brand manager, or someone granted Brand Kit edit access can create a brand kit here." },
      { status: 403 },
    );
  }

  if(parsed.data.isDefault)await clearDefault(supabase,user.id,workspace.activeBusinessId);
  const { data: kit, error } = await supabase
    .from("business_brand_kits")
    .insert({
      owner_id: user.id,
      business_id: parsed.data.businessId ?? null,
      name: parsed.data.name,
      logo_url: parsed.data.logoUrl,
      primary_color: parsed.data.primaryColor,
      accent_color: parsed.data.accentColor,
      background_color: parsed.data.backgroundColor,
      text_color: parsed.data.textColor,
      font_display: parsed.data.fontDisplay,
      font_body: parsed.data.fontBody,
      logos:parsed.data.logos,color_roles:parsed.data.colorRoles,typography_roles:parsed.data.typographyRoles,imagery_rules:parsed.data.imageryRules,voice_rules:parsed.data.voiceRules,approved_asset_ids:parsed.data.approvedAssetIds,is_default:parsed.data.isDefault,
    })
    .select(BRAND_KIT_SELECT)
    .single();

  if (error || !kit) {
    return NextResponse.json({ error: "Could not save brand kit." }, { status: 500 });
  }

  return NextResponse.json({ kit });
}

const patchKitSchema = brandKitSchema.partial().extend({
  id: z.string().uuid().optional(),
});

export async function PATCH(req: Request) {
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const workspace = await loadActiveWorkspaceScope(supabase, user.id);
  const parsed = patchKitSchema.safeParse(body);
  if (!parsed.success || !parsed.data.id) {
    return NextResponse.json({ error: "Brand kit id required." }, { status: 400 });
  }

  if (parsed.data.businessId !== undefined && (parsed.data.businessId ?? null) !== workspace.activeBusinessId) {
    return NextResponse.json({ error: "Brand kit cannot be moved outside the active Kebu space." }, { status: 409 });
  }

  let existingQuery = supabase.from("business_brand_kits").select("id, owner_id, business_id").eq("id", parsed.data.id);
  existingQuery = workspace.activeBusinessId
    ? existingQuery.eq("business_id", workspace.activeBusinessId)
    : existingQuery.is("business_id", null).eq("owner_id", user.id);
  const { data: existing } = await existingQuery.maybeSingle();
  if (!existing) {
    return NextResponse.json({ error: "Brand kit not found." }, { status: 404 });
  }
  const allowedToEdit = await canEditBusinessBrandKit(supabase, {
    userId: user.id,
    businessId: existing.business_id,
    ownerId: existing.owner_id,
    callerRole: workspace.role,
  });
  if (!allowedToEdit) {
    return NextResponse.json(
      { error: "Only the business owner, an administrator, a brand manager, or someone granted Brand Kit edit access can update this brand kit." },
      { status: 403 },
    );
  }

  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if(parsed.data.isDefault)await clearDefault(supabase,user.id,workspace.activeBusinessId,parsed.data.id);
  if (parsed.data.name !== undefined) patch.name = parsed.data.name;
  if (parsed.data.logoUrl !== undefined) patch.logo_url = parsed.data.logoUrl;
  if (parsed.data.primaryColor !== undefined) patch.primary_color = parsed.data.primaryColor;
  if (parsed.data.accentColor !== undefined) patch.accent_color = parsed.data.accentColor;
  if (parsed.data.backgroundColor !== undefined) patch.background_color = parsed.data.backgroundColor;
  if (parsed.data.textColor !== undefined) patch.text_color = parsed.data.textColor;
  if (parsed.data.fontDisplay !== undefined) patch.font_display = parsed.data.fontDisplay;
  if (parsed.data.fontBody !== undefined) patch.font_body = parsed.data.fontBody;
  if(parsed.data.logos!==undefined)patch.logos=parsed.data.logos;if(parsed.data.colorRoles!==undefined)patch.color_roles=parsed.data.colorRoles;if(parsed.data.typographyRoles!==undefined)patch.typography_roles=parsed.data.typographyRoles;if(parsed.data.imageryRules!==undefined)patch.imagery_rules=parsed.data.imageryRules;if(parsed.data.voiceRules!==undefined)patch.voice_rules=parsed.data.voiceRules;if(parsed.data.approvedAssetIds!==undefined)patch.approved_asset_ids=parsed.data.approvedAssetIds;if(parsed.data.isDefault!==undefined)patch.is_default=parsed.data.isDefault;
  if (parsed.data.businessId !== undefined) patch.business_id = parsed.data.businessId;

  let updateQuery = supabase
    .from("business_brand_kits")
    .update(patch)
    .eq("id", parsed.data.id);
  updateQuery = workspace.activeBusinessId
    ? updateQuery.eq("business_id", workspace.activeBusinessId)
    : updateQuery.is("business_id", null).eq("owner_id", user.id);
  const { data: kit, error } = await updateQuery
    .select(BRAND_KIT_SELECT)
    .single();

  if (error || !kit) {
    return NextResponse.json({ error: "Could not update brand kit." }, { status: 404 });
  }

  return NextResponse.json({ kit });
}

const deleteKitSchema = z.object({ id: z.string().uuid() });

/**
 * Write authorization: the kit's own creator, an owner/administrator/
 * brand_manager business member, or someone holding an explicit
 * `business_brand_kit_editors` grant — see lib/studio/brand-kit-permissions.ts
 * and supabase/rollouts/business-brand-kit-permissions.sql (RLS enforces
 * the same rule server-side; this app-layer check exists only to return a
 * clean 403 before the request ever reaches the database). A kit
 * referenced by a studio_campaign_projects row has that reference set to
 * NULL on delete (schema default), not blocked. The delete itself is
 * captured in business_brand_kit_versions by a trigger, so the audit trail
 * survives even though the row doesn't.
 */
export async function DELETE(req: Request) {
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;

  const url = new URL(req.url);
  const parsed = deleteKitSchema.safeParse({ id: url.searchParams.get("id") });
  if (!parsed.success) {
    return NextResponse.json({ error: "Brand kit id required." }, { status: 400 });
  }

  const workspace = await loadActiveWorkspaceScope(supabase, user.id);
  let existingQuery = supabase.from("business_brand_kits").select("id, owner_id, business_id").eq("id", parsed.data.id);
  existingQuery = workspace.activeBusinessId
    ? existingQuery.eq("business_id", workspace.activeBusinessId)
    : existingQuery.is("business_id", null).eq("owner_id", user.id);
  const { data: existing } = await existingQuery.maybeSingle();
  if (!existing) {
    return NextResponse.json({ error: "Brand kit not found." }, { status: 404 });
  }
  const allowedToDelete = await canEditBusinessBrandKit(supabase, {
    userId: user.id,
    businessId: existing.business_id,
    ownerId: existing.owner_id,
    callerRole: workspace.role,
  });
  if (!allowedToDelete) {
    return NextResponse.json(
      { error: "Only the business owner, an administrator, a brand manager, or someone granted Brand Kit edit access can delete this brand kit." },
      { status: 403 },
    );
  }

  const { data: deleted, error } = await supabase
    .from("business_brand_kits")
    .delete()
    .eq("id", parsed.data.id)
    .select("id")
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: "Could not delete brand kit." }, { status: 500 });
  }
  if (!deleted) {
    return NextResponse.json({ error: "Brand kit not found." }, { status: 404 });
  }

  return NextResponse.json({ deleted: true, id: deleted.id });
}
