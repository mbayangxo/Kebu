import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { requireUser } from "@/lib/create/auth";

const action = z.discriminatedUnion("type", [
  z.object({ type: z.literal("catalog"), priceList: z.string().trim().min(1).max(12000) }),
  z.object({ type: z.literal("invite"), email: z.email().max(254).transform(e => e.toLowerCase()) }),
  z.object({ type: z.literal("revoke"), userId: z.uuid() }),
  z.object({ type: z.literal("cancel"), email: z.email() }),
]);
type Context = { params: Promise<{ id: string }> };
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

async function owner(ctx: Context) {
  const auth = await requireUser();
  if ("error" in auth) return auth;
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return { error: json({ error: "Shop not found." }, 404) };
  const { supabase, user } = auth;
  const { data, error } = await supabase.from("projects").select("subdomain").eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (error) return { error: json({ error: "Could not verify shop ownership." }, 503) };
  if (!data) return { error: json({ error: "Wholesale settings are available to the shop owner." }, 403) };
  return { supabase, id, subdomain: data.subdomain as string | null };
}
export async function GET(_req: Request, ctx: Context) {
  const auth = await owner(ctx);
  if ("error" in auth) return auth.error;
  const { supabase, id, subdomain } = auth;
  const [catalog, members, invites] = await Promise.all([
    supabase.from("shop_wholesale_catalogs").select("price_list").eq("project_id", id).maybeSingle(),
    supabase.from("shop_wholesale_members").select("user_id,email,granted_at").eq("project_id", id).order("granted_at", { ascending: false }).limit(100),
    supabase.from("shop_wholesale_invites").select("email,expires_at").eq("project_id", id).is("consumed_at", null).order("expires_at", { ascending: false }).limit(100),
  ]);
  if (catalog.error || members.error || invites.error) return json({ error: "Wholesale settings could not load." }, 503);
  return json({ priceList: catalog.data?.price_list ?? "", members: members.data, invites: invites.data, subdomain });
}
export async function POST(req: Request, ctx: Context) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json") return json({ error: "JSON required." }, 415);
  const auth = await owner(ctx);
  if ("error" in auth) return auth.error;
  const parsed = action.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Check the price list or email address and try again." }, 400);
  const { supabase, id } = auth;
  const op = parsed.data;
  if (op.type === "catalog") {
    const { error } = await supabase.from("shop_wholesale_catalogs").upsert({ project_id: id, price_list: op.priceList, updated_at: new Date().toISOString() });
    return error ? json({ error: "Price list could not be saved." }, 503) : json({ ok: true });
  }
  if (op.type === "invite") {
    const code = randomBytes(18).toString("base64url");
    const { error } = await supabase.from("shop_wholesale_invites").insert({ project_id: id, email: op.email, code_hash: createHash("sha256").update(code).digest("hex") });
    if (error?.code === "23505") return json({ error: "Cancel the existing invitation before creating a new one." }, 409);
    return error ? json({ error: "Invitation could not be created." }, 503) : json({ code });
  }
  if (op.type === "cancel") {
    const { error } = await supabase.from("shop_wholesale_invites").delete().eq("project_id", id).eq("email", op.email).is("consumed_at", null);
    return error ? json({ error: "Could not cancel invitation." }, 503) : json({ ok: true });
  }
  const { error } = await supabase.from("shop_wholesale_members").delete().eq("project_id", id).eq("user_id", op.userId);
  return error ? json({ error: "Could not revoke access." }, 503) : json({ ok: true });
}
