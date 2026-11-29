import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { authRateLimit } from "@/lib/api-guard";
import { requireUser } from "@/lib/create/auth";
import { isPublicSite } from "@/lib/create/site-visibility-access";
import { loadPublicDeployment } from "@/lib/create/public-site-loader";

type Context = { params: Promise<{ subdomain: string }> };
const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

async function resolveAccount(ctx: Context) {
  const auth = await requireUser();
  if ("error" in auth) return auth;
  const { subdomain } = await ctx.params;
  if (!(await isPublicSite(subdomain))) return { error: json({ error: "Wholesale is unavailable." }, 404) };
  const deployment = await loadPublicDeployment(subdomain);
  if (!deployment || deployment.billingSuspended !== false) return { error: json({ error: "Wholesale is unavailable." }, 404) };
  return { db: auth.supabase, id: deployment.projectId };
}
export async function GET(_req: Request, ctx: Context) {
  const account = await resolveAccount(ctx);
  if ("error" in account) return account.error;
  const result = await account.db.rpc("shop_wholesale_read", { p_project_id: account.id });
  if (result.error) return json({ error: "Could not load wholesale pricing." }, 503);
  return json({ priceList: result.data ?? null });
}
export async function POST(req: Request, ctx: Context) {
  const blocked = assertSameOriginMutation(req) ?? authRateLimit(req);
  if (blocked) return blocked;
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json") return json({ error: "JSON required." }, 415);
  const account = await resolveAccount(ctx);
  if ("error" in account) return account.error;
  const body = await req.json().catch(() => null);
  const code = typeof body?.code === "string" ? body.code.trim() : "";
  if (!/^[A-Za-z0-9_-]{24}$/.test(code)) return json({ error: "Check your invitation code." }, 400);
  const result = await account.db.rpc("shop_wholesale_redeem", { p_project_id: account.id, p_code_hash: createHash("sha256").update(code).digest("hex") });
  if (result.error) return json({ error: "Could not check the invitation. Try again." }, 503);
  return result.data === true ? json({ ok: true }) : json({ error: "This invitation isn’t available for your account. Check that you signed in with the invited email." }, 403);
}
