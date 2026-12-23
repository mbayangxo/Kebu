import { NextResponse } from "next/server";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser } from "@/lib/create/auth";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { builderRateLimit } from "@/lib/api-guard";
import {
  STICKER_COLLECTION_SELECT,
  STICKER_COLLECTIONS_TABLE_MISSING,
  stickerCollectionInputSchema,
  type StickerCollectionRow,
} from "@/lib/studio/sticker-collections";

export const dynamic = "force-dynamic";

function tableMissing(message: string | undefined): boolean {
  return Boolean(message?.includes("does not exist") || message?.includes("schema cache"));
}

/** My sticker collections — shared with my active business's team, same scoping as Brand Kits. */
export async function GET() {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;

  const workspace = await loadActiveWorkspaceScope(supabase, user.id);
  let query = supabase.from("studio_sticker_collections").select(STICKER_COLLECTION_SELECT).order("updated_at", { ascending: false });
  query = workspace.activeBusinessId ? query.eq("business_id", workspace.activeBusinessId) : query.is("business_id", null).eq("owner_id", user.id);

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: tableMissing(error.message) ? STICKER_COLLECTIONS_TABLE_MISSING : "Could not load sticker collections." }, { status: tableMissing(error.message) ? 503 : 500 });
  }
  return NextResponse.json({ collections: (data ?? []) as StickerCollectionRow[] });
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
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = stickerCollectionInputSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Check the collection's name and items." }, { status: 400 });
  }

  const workspace = await loadActiveWorkspaceScope(supabase, user.id);
  if ((parsed.data.businessId ?? null) !== workspace.activeBusinessId) {
    return NextResponse.json({ error: "A sticker collection must be saved inside the active Kebu space." }, { status: 409 });
  }

  const { data, error } = await supabase
    .from("studio_sticker_collections")
    .insert({ owner_id: user.id, business_id: parsed.data.businessId ?? null, name: parsed.data.name, items: parsed.data.items })
    .select(STICKER_COLLECTION_SELECT)
    .single();

  if (error) {
    return NextResponse.json({ error: tableMissing(error.message) ? STICKER_COLLECTIONS_TABLE_MISSING : "Could not save this sticker collection." }, { status: tableMissing(error.message) ? 503 : 500 });
  }
  return NextResponse.json({ collection: data as StickerCollectionRow });
}
