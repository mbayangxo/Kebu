import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import {
  STICKER_COLLECTION_SELECT,
  STICKER_COLLECTIONS_TABLE_MISSING,
  stickerCollectionItemSchema,
  type StickerCollectionRow,
} from "@/lib/studio/sticker-collections";

export const dynamic = "force-dynamic";

function tableMissing(message: string | undefined): boolean {
  return Boolean(message?.includes("does not exist") || message?.includes("schema cache"));
}

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Invalid collection id." }, { status: 400 });

  const { data, error } = await auth.supabase.from("studio_sticker_collections").select(STICKER_COLLECTION_SELECT).eq("id", id).maybeSingle();
  if (error) {
    return NextResponse.json({ error: tableMissing(error.message) ? STICKER_COLLECTIONS_TABLE_MISSING : "Could not load this sticker collection." }, { status: tableMissing(error.message) ? 503 : 500 });
  }
  if (!data) return NextResponse.json({ error: "Sticker collection not found." }, { status: 404 });
  return NextResponse.json({ collection: data as StickerCollectionRow });
}

const patchSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  items: z.array(stickerCollectionItemSchema).max(200).optional(),
});

/** Only the owner may update — RLS backs this up independently (see supabase/rollouts/sticker-collections.sql). */
export async function PATCH(req: Request, { params }: Params) {
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;
  const limited = builderRateLimit(req);
  if (limited) return limited;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Invalid collection id." }, { status: 400 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Check the collection's name and items." }, { status: 400 });

  const patch: Record<string, unknown> = {};
  if (parsed.data.name !== undefined) patch.name = parsed.data.name;
  if (parsed.data.items !== undefined) patch.items = parsed.data.items;
  if (!Object.keys(patch).length) return NextResponse.json({ error: "Nothing to update." }, { status: 400 });

  const { data, error } = await auth.supabase.from("studio_sticker_collections").update(patch).eq("id", id).select(STICKER_COLLECTION_SELECT).maybeSingle();
  if (error) {
    return NextResponse.json({ error: tableMissing(error.message) ? STICKER_COLLECTIONS_TABLE_MISSING : "Could not update this sticker collection." }, { status: tableMissing(error.message) ? 503 : 500 });
  }
  if (!data) return NextResponse.json({ error: "Sticker collection not found." }, { status: 404 });
  return NextResponse.json({ collection: data as StickerCollectionRow });
}

export async function DELETE(req: Request, { params }: Params) {
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Invalid collection id." }, { status: 400 });

  const { data, error } = await auth.supabase.from("studio_sticker_collections").delete().eq("id", id).select("id").maybeSingle();
  if (error) {
    return NextResponse.json({ error: tableMissing(error.message) ? STICKER_COLLECTIONS_TABLE_MISSING : "Could not delete this sticker collection." }, { status: tableMissing(error.message) ? 503 : 500 });
  }
  if (!data) return NextResponse.json({ error: "Sticker collection not found." }, { status: 404 });
  return NextResponse.json({ deleted: true, id: data.id });
}
