import { type NextRequest } from "next/server";
import { z } from "zod";
import { createClient as createServiceClient } from "@supabase/supabase-js";
import { aiRateLimit } from "@/lib/api-guard";
import { hasSiteAccess, loadSiteVisibility } from "@/lib/create/site-visibility-access";
import { effectiveSiteVisibility } from "@/lib/create/site-visibility";
import { loadPublicDeployment } from "@/lib/create/public-site-loader";
import {
  buildCustomerAgentSystemPrompt,
  extractCustomerKnowledgeFromDefinition,
  loadCustomerAgentProject,
  loadCustomerCatalog,
} from "@/lib/yande/customer-knowledge";
import { YANDE_CHAT_MAX_CONTEXT, YANDE_CHAT_MAX_MESSAGE, YANDE_CHAT_MAX_TURNS } from "@/lib/yande/conversation";
import { yandeChat, yandeConfigured } from "@/lib/yande/gateway";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ subdomain: string }> };

const content = z.string().trim().min(1).max(YANDE_CHAT_MAX_MESSAGE);
const payload = z
  .strictObject({
    message: content,
    history: z.array(z.strictObject({ role: z.enum(["user", "assistant"]), content })).max(YANDE_CHAT_MAX_TURNS * 2),
  })
  .refine(
    ({ message, history }) =>
      history.length % 2 === 0 &&
      history.every(({ role }, index) => role === (index % 2 === 0 ? "user" : "assistant")) &&
      history.reduce((size, turn) => size + turn.content.length, message.length) <= YANDE_CHAT_MAX_CONTEXT,
  );

const json = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

function serviceClientOrNull() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createServiceClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function readPayload(req: NextRequest) {
  const reader = req.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let raw = "";
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 56_000) {
        await reader.cancel();
        return null;
      }
      raw += decoder.decode(part.value, { stream: true });
    }
    const data = payload.safeParse(JSON.parse(raw + decoder.decode()));
    return data.success ? data.data : null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

/**
 * Yande Customer Agent — the live chat a customer on a published Kebu site
 * can talk to. Grounded only in this project's real product catalog and its
 * own published FAQ/policy pages (see lib/yande/customer-knowledge.ts); it
 * never places orders, issues refunds, or touches payment/account data.
 * Anonymous, public endpoint (site visitors hold no Kebu account) — access
 * is gated by the project's own real site-visibility rules instead of a
 * signed-in session, the same way the password-protected preview flow is.
 */
export async function POST(req: NextRequest, { params }: Params) {
  if (
    req.headers.get("origin") !== req.nextUrl.origin ||
    !/^application\/json(?:;|$)/i.test(req.headers.get("content-type") ?? "")
  ) {
    return json({ error: "Send your message from this site's chat widget." }, 403);
  }
  const limited = aiRateLimit(req);
  if (limited) return limited;
  if (!yandeConfigured()) {
    return json({ error: "This site's customer chat is not connected to an AI provider yet." }, 503);
  }

  const { subdomain: rawSubdomain } = await params;
  const subdomain = rawSubdomain.trim().toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(subdomain)) {
    return json({ error: "Site not found." }, 404);
  }

  let site;
  try {
    site = await loadSiteVisibility(subdomain);
  } catch {
    return json({ error: "Customer chat is unavailable right now." }, 503);
  }
  if (!site || site.status !== "published") {
    return json({ error: "This site isn't live yet." }, 404);
  }

  const visibility = effectiveSiteVisibility(site);
  if (visibility !== "public") {
    const allowed = site.site_password_hash ? await hasSiteAccess(req, subdomain, site.site_password_hash) : false;
    if (!allowed) return json({ error: "This site is private." }, 403);
  }

  const agentProject = await loadCustomerAgentProject(subdomain);
  if (!agentProject?.enabled) {
    return json({ error: "Customer chat is not turned on for this site." }, 404);
  }

  const deployment = await loadPublicDeployment(subdomain);
  if (!deployment) {
    return json({ error: "This site isn't live yet." }, 404);
  }

  const conversation = await readPayload(req);
  if (!conversation) {
    return json({ error: "That message is too long or invalid. Start a new chat or shorten your message." }, 400);
  }

  const service = serviceClientOrNull();
  if (!service) {
    return json({ error: "Customer chat is unavailable right now." }, 503);
  }

  const { faq, policies } = extractCustomerKnowledgeFromDefinition(deployment.definition);
  const products = await loadCustomerCatalog(service, agentProject.projectId);
  const systemPrompt = buildCustomerAgentSystemPrompt(agentProject.title, { products, faq, policies });

  try {
    const { reply } = await yandeChat({
      feature: "customer_agent",
      userId: null,
      systemPrompt,
      userMessage: conversation.message,
      history: conversation.history,
      maxTokens: 1_024,
      requireComplete: true,
    });
    return json({ reply });
  } catch {
    return json({ error: "Couldn't get a reply just now. Try again in a moment, or contact the business directly." }, 502);
  }
}
