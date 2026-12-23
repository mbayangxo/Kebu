import { type NextRequest } from "next/server";
import { z } from "zod";
import { requireUser, logCreate } from "@/lib/create/auth";
import { aiRateLimit } from "@/lib/api-guard";
import { assertShopProjectAccess } from "@/lib/shop/shop-project-access";
import { computeFrequentlyBoughtTogether, type OrderItemForCoPurchase } from "@/lib/shop/co-purchase-insights";
import { buildSalesAgentSystemPrompt } from "@/lib/yande/sales-insights";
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
 * Yande Sales — a private, owner/team-only advisor over this project's own
 * real "frequently bought together" pairs, computed deterministically from
 * its real shop_order_items rows (lib/shop/co-purchase-insights.ts) —
 * never a guessed bundle, never shown to customers, never an action taken
 * on the owner's behalf.
 */
export async function POST(req: NextRequest, { params }: Params) {
  if (
    req.headers.get("origin") !== req.nextUrl.origin ||
    !/^application\/json(?:;|$)/i.test(req.headers.get("content-type") ?? "")
  ) {
    return json({ error: "Send your message from the Shop sales assistant." }, 403);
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
    action: "yande-sales",
  });
  if (!access) {
    return json({ error: "Project not found." }, 404);
  }
  const { project, db } = access;

  const rangeDays = Math.min(365, Math.max(1, parsed.data.days ?? 90));
  const since = new Date(Date.now() - rangeDays * 24 * 60 * 60 * 1000).toISOString();

  const { data: itemRows, error: itemsErr } = await db
    .from("shop_order_items")
    .select("order_id, product_id, product_name, created_at")
    .eq("project_id", projectId)
    .gte("created_at", since)
    .limit(5_000);

  if (itemsErr) {
    return json(
      {
        error: itemsErr.message?.includes("does not exist")
          ? "Order items missing. Apply the shop order items migration."
          : "Could not load your shop's real order history.",
        detail: sanitizeApiError(itemsErr.message),
      },
      500,
    );
  }

  const items: OrderItemForCoPurchase[] = (itemRows ?? [])
    .filter((row) => row.product_id)
    .map((row) => ({
      orderId: row.order_id as string,
      productId: row.product_id as string,
      productName: (row.product_name as string) ?? "Unnamed product",
    }));

  const pairs = computeFrequentlyBoughtTogether(items);
  const systemPrompt = buildSalesAgentSystemPrompt(project.title ?? "Your shop", pairs);

  try {
    const { reply } = await yandeChat({
      feature: "sales_agent",
      userId: user.id,
      systemPrompt,
      userMessage: parsed.data.message,
      history: parsed.data.history,
      maxTokens: 1_024,
      requireComplete: true,
    });
    logCreate("shop.yande_sales_asked", { projectId, userId: user.id, rangeDays, via: access.via, pairs: pairs.length });
    return json({ reply });
  } catch {
    return json({ error: "Yande couldn't finish that reply. Your message is ready to retry." }, 502);
  }
}
