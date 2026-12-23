import { type NextRequest } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { aiRateLimit } from "@/lib/api-guard";
import {
  hasVerifiedAfricanOpportunityAccess,
  loadAfricanOpportunityEntitlement,
} from "@/lib/entitlements/african-opportunity-access";
import { listOpportunityListings } from "@/lib/opportunity/listings";
import { buildResearchAgentSystemPrompt } from "@/lib/yande/opportunity-research";
import { YANDE_CHAT_MAX_CONTEXT, YANDE_CHAT_MAX_MESSAGE, YANDE_CHAT_MAX_TURNS } from "@/lib/yande/conversation";
import { yandeChat, yandeConfigured } from "@/lib/yande/gateway";
import type { FundingType, Sector } from "@/lib/types";

export const dynamic = "force-dynamic";

const content = z.string().trim().min(1).max(YANDE_CHAT_MAX_MESSAGE);
const payload = z
  .strictObject({
    message: content,
    history: z.array(z.strictObject({ role: z.enum(["user", "assistant"]), content })).max(YANDE_CHAT_MAX_TURNS * 2),
    // The same real filter shape /api/opportunity/listings already takes —
    // never opportunity content itself, which the client could forge.
    filters: z
      .strictObject({
        type: z.string().max(60).optional().nullable(),
        sector: z.string().max(60).optional().nullable(),
        country: z.string().max(120).optional().nullable(),
        city: z.string().max(120).optional().nullable(),
        town: z.string().max(120).optional().nullable(),
        diaspora: z.boolean().optional(),
        q: z.string().max(200).optional().nullable(),
      })
      .optional(),
  })
  .refine(
    ({ message, history }) =>
      history.length % 2 === 0 &&
      history.every(({ role }, index) => role === (index % 2 === 0 ? "user" : "assistant")) &&
      history.reduce((size, turn) => size + turn.content.length, message.length) <= YANDE_CHAT_MAX_CONTEXT,
  );

const json = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

/**
 * Yande Research — real, sourced answers over Opportunity OS's own real
 * listings. Reuses the exact same real-data query
 * (lib/opportunity/listings.ts's listOpportunityListings, with the same
 * filters the listings page itself applies) and the same entitlement gate
 * /api/opportunity/listings already enforces — never a side door around
 * that access control, and never a second, re-derived set of listings.
 */
export async function POST(req: NextRequest) {
  if (
    req.headers.get("origin") !== req.nextUrl.origin ||
    !/^application\/json(?:;|$)/i.test(req.headers.get("content-type") ?? "")
  ) {
    return json({ error: "Send your question from the Opportunity Research assistant." }, 403);
  }
  const limited = aiRateLimit(req);
  if (limited) return limited;
  if (!yandeConfigured()) {
    return json({ error: "Yande is not connected to an AI provider in this environment." }, 503);
  }

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body." }, 400);
  }
  const parsed = payload.safeParse(body);
  if (!parsed.success) {
    return json({ error: "That question is too long or invalid. Start a new chat or shorten your message." }, 400);
  }

  const entitlement = await loadAfricanOpportunityEntitlement({ supabase, userId: user.id, sync: false });
  if (!hasVerifiedAfricanOpportunityAccess(entitlement)) {
    return json({ error: "Verified African Opportunity access required.", needsEntitlement: true }, 403);
  }

  const filters = parsed.data.filters ?? {};
  const { listings, error: listErr } = await listOpportunityListings(supabase, {
    type: (filters.type as FundingType | null) ?? null,
    sector: (filters.sector as Sector | null) ?? null,
    country: filters.country ?? null,
    city: filters.city ?? null,
    town: filters.town ?? null,
    diaspora: filters.diaspora ?? false,
    q: filters.q ?? null,
    limit: 40,
  });

  if (listErr) {
    return json({ error: "Could not load listings right now." }, 500);
  }

  const systemPrompt = buildResearchAgentSystemPrompt(listings ?? []);

  try {
    const { reply } = await yandeChat({
      feature: "opportunity_research_agent",
      userId: user.id,
      systemPrompt,
      userMessage: parsed.data.message,
      history: parsed.data.history,
      maxTokens: 1_024,
      requireComplete: true,
    });
    return json({ reply, matchCount: listings?.length ?? 0 });
  } catch {
    return json({ error: "Yande couldn't finish that reply. Your message is ready to retry." }, 502);
  }
}
