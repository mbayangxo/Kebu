import { type NextRequest } from "next/server";
import { z } from "zod";
import { requireUser, logCreate } from "@/lib/create/auth";
import { aiRateLimit } from "@/lib/api-guard";
import { assertShopProjectAccess } from "@/lib/shop/shop-project-access";
import { buildCommerceAnalytics, type CommerceOrderInput } from "@/lib/shop/commerce-insights";
import { buildFinanceAgentSystemPrompt } from "@/lib/yande/finance-insights";
import { YANDE_CHAT_MAX_CONTEXT, YANDE_CHAT_MAX_MESSAGE, YANDE_CHAT_MAX_TURNS } from "@/lib/yande/conversation";
import { yandeChat, yandeConfigured } from "@/lib/yande/gateway";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const content = z.string().trim().min(1).max(YANDE_CHAT_MAX_MESSAGE);
const payload = z
  .strictObject({
    message: content,
    history: z.array(z.strictObject({ role: z.enum(["user", "assistant"]), content })).max(YANDE_CHAT_MAX_TURNS * 2),
    /** Same range the owner is already looking at in the Shop Analytics tab. */
    days: z.number().int().min(1).max(365).optional(),
  })
  .refine(
    ({ message, history }) =>
      history.length % 2 === 0 &&
      history.every(({ role }, index) => role === (index % 2 === 0 ? "user" : "assistant")) &&
      history.reduce((size, turn) => size + turn.content.length, message.length) <= YANDE_CHAT_MAX_CONTEXT,
  );

const json = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

/**
 * Yande Finance — a private, owner/team-only advisor over this project's
 * own real Shop numbers. Deliberately reuses the exact same real-order +
 * refund-ledger query and buildCommerceAnalytics() pure computation the
 * Shop Analytics tab itself uses (app/api/projects/[id]/shop-analytics/
 * route.ts) — never a separate, re-derived set of numbers. Cart-abandonment
 * and visitor/traffic analysis are deliberately not loaded here; the
 * system prompt says so honestly rather than passing a misleading zero.
 */
export async function POST(req: NextRequest, { params }: Params) {
  if (
    req.headers.get("origin") !== req.nextUrl.origin ||
    !/^application\/json(?:;|$)/i.test(req.headers.get("content-type") ?? "")
  ) {
    return json({ error: "Send your message from the Shop analytics assistant." }, 403);
  }
  const limited = aiRateLimit(req);
  if (limited) return limited;
  if (!yandeConfigured()) {
    return json({ error: "Yande is not connected to an AI provider in this environment." }, 503);
  }

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;

  if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId)) {
    return json({ error: "Invalid project id." }, 400);
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body." }, 400);
  }
  const parsed = payload.safeParse(body);
  if (!parsed.success) {
    return json({ error: "That message is too long or invalid. Start a new chat or shorten your message." }, 400);
  }

  const access = await assertShopProjectAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId,
    action: "yande-finance",
  });
  if (!access) {
    return json({ error: "Project not found." }, 404);
  }
  const { project, db } = access;

  const rangeDays = Math.min(365, Math.max(1, parsed.data.days ?? 30));
  const since = new Date(Date.now() - rangeDays * 24 * 60 * 60 * 1000).toISOString();

  const { data: orderRows, error: orderErr } = await db
    .from("shop_orders")
    .select(
      "id, product_name, quantity, payment_status, payment_preference, status, amount_xof, customer_phone, customer_email, customer_user_id, discount_code, channel, sales_segment, created_at, updated_at",
    )
    .eq("project_id", projectId)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(2000);

  if (orderErr) {
    return json(
      {
        error: orderErr.message?.includes("does not exist")
          ? "Shop orders missing. Apply APPLY_SHOP_ORDERS.sql."
          : "Could not load your shop's real numbers.",
        detail: sanitizeApiError(orderErr.message),
      },
      500,
    );
  }

  const orderIds = (orderRows ?? []).map((o) => o.id);
  const refundedByOrder = new Map<string, number>();
  if (orderIds.length > 0) {
    const { data: refundRows, error: refundErr } = await db
      .from("shop_payment_ledger_events")
      .select("order_id, amount_xof")
      .eq("project_id", projectId)
      .eq("event_type", "refunded")
      .in("order_id", orderIds);
    if (!refundErr) {
      for (const row of refundRows ?? []) {
        const oid = row.order_id as string | null;
        if (!oid) continue;
        refundedByOrder.set(oid, (refundedByOrder.get(oid) ?? 0) + (Number(row.amount_xof) || 0));
      }
    }
  }

  const ordersWithLedger: CommerceOrderInput[] = (orderRows ?? []).map((o) => ({
    ...(o as CommerceOrderInput),
    refunded_xof: refundedByOrder.get(o.id) ?? 0,
  }));

  const summary = buildCommerceAnalytics({
    rangeDays,
    projectId,
    orders: ordersWithLedger,
    drafts: [],
  });

  const systemPrompt = buildFinanceAgentSystemPrompt(project.title ?? "Your shop", summary);

  try {
    const { reply } = await yandeChat({
      feature: "finance_agent",
      userId: user.id,
      systemPrompt,
      userMessage: parsed.data.message,
      history: parsed.data.history,
      maxTokens: 1_024,
      requireComplete: true,
    });
    logCreate("shop.yande_finance_asked", { projectId, userId: user.id, rangeDays, via: access.via });
    return json({ reply });
  } catch {
    return json({ error: "Yande couldn't finish that reply. Your message is ready to retry." }, 502);
  }
}
