import { NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { requireUser } from "@/lib/create/auth";
import {
  deliveryAddressForStorage,
  MAX_SAVED_ADDRESSES,
  readStoredDeliveryAddress,
  savedAddressInputSchema,
  type SavedDeliveryAddress,
} from "@/lib/shop/delivery-address";

export const dynamic = "force-dynamic";

/**
 * The signed-in customer's own delivery address book (One Kebu Account, so it
 * follows them across shops). Every read and write goes through the
 * customer's session and RLS — never the service role — so no merchant or
 * other user can reach it.
 */
type Row = { id: string; label: string | null; address: unknown; is_default: boolean; updated_at: string };

function toSaved(rows: Row[]): SavedDeliveryAddress[] {
  return rows.flatMap((r) => {
    const address = readStoredDeliveryAddress(r.address);
    return address ? [{ id: r.id, label: r.label, address, isDefault: r.is_default, updatedAt: r.updated_at }] : [];
  });
}

function unavailable(error: { message?: string } | null | undefined) {
  return /shop_customer_addresses|does not exist|schema cache/i.test(error?.message ?? "")
    ? NextResponse.json({ error: "Saved addresses are not available yet.", addresses: [] }, { status: 503 })
    : NextResponse.json({ error: "Could not load your addresses.", addresses: [] }, { status: 500 });
}

async function list(supabase: SupabaseClient, userId: string) {
  return supabase
    .from("shop_customer_addresses")
    .select("id, label, address, is_default, updated_at")
    .eq("user_id", userId)
    .order("is_default", { ascending: false })
    .order("updated_at", { ascending: false })
    .limit(MAX_SAVED_ADDRESSES);
}

export async function GET() {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { data, error } = await list(auth.supabase, auth.user.id);
  if (error) return unavailable(error);
  return NextResponse.json({ addresses: toSaved((data ?? []) as Row[]) }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: Request) {
  const origin = assertSameOriginMutation(req);
  if (origin) return origin;
  const limited = builderRateLimit(req);
  if (limited) return limited;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const parsed = savedAddressInputSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the address.", issues: parsed.error.flatten() }, { status: 400 });
  }
  const { supabase, user } = auth;
  const existing = await list(supabase, user.id);
  if (existing.error) return unavailable(existing.error);
  if ((existing.data ?? []).length >= MAX_SAVED_ADDRESSES) {
    return NextResponse.json({ error: `You can save up to ${MAX_SAVED_ADDRESSES} addresses. Remove one first.` }, { status: 409 });
  }
  const makeDefault = parsed.data.isDefault === true || (existing.data ?? []).length === 0;
  if (makeDefault) {
    await supabase.from("shop_customer_addresses").update({ is_default: false }).eq("user_id", user.id).eq("is_default", true);
  }
  const { data, error } = await supabase
    .from("shop_customer_addresses")
    .insert({ user_id: user.id, label: parsed.data.label ?? null, address: deliveryAddressForStorage(parsed.data.address), is_default: makeDefault })
    .select("id, label, address, is_default, updated_at")
    .single();
  if (error || !data) {
    return /Address book is full/.test(error?.message ?? "")
      ? NextResponse.json({ error: `You can save up to ${MAX_SAVED_ADDRESSES} addresses. Remove one first.` }, { status: 409 })
      : unavailable(error);
  }
  return NextResponse.json({ address: toSaved([data as Row])[0] }, { status: 201 });
}

const patchSchema = savedAddressInputSchema.partial().extend({ id: z.string().uuid() });

export async function PATCH(req: Request) {
  const origin = assertSameOriginMutation(req);
  if (origin) return origin;
  const limited = builderRateLimit(req);
  if (limited) return limited;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the address." }, { status: 400 });
  const { supabase, user } = auth;
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (parsed.data.label !== undefined) patch.label = parsed.data.label ?? null;
  if (parsed.data.address) patch.address = deliveryAddressForStorage(parsed.data.address);
  if (parsed.data.isDefault === true) {
    await supabase.from("shop_customer_addresses").update({ is_default: false }).eq("user_id", user.id).eq("is_default", true).neq("id", parsed.data.id);
    patch.is_default = true;
  }
  const { data, error } = await supabase
    .from("shop_customer_addresses").update(patch).eq("id", parsed.data.id).eq("user_id", user.id)
    .select("id, label, address, is_default, updated_at").maybeSingle();
  if (error) return unavailable(error);
  if (!data) return NextResponse.json({ error: "Address not found." }, { status: 404 });
  return NextResponse.json({ address: toSaved([data as Row])[0] });
}

export async function DELETE(req: Request) {
  const origin = assertSameOriginMutation(req);
  if (origin) return origin;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Invalid address." }, { status: 400 });
  const { data, error } = await auth.supabase
    .from("shop_customer_addresses").delete().eq("id", id).eq("user_id", auth.user.id).select("id");
  if (error) return unavailable(error);
  if (!data?.length) return NextResponse.json({ error: "Address not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
