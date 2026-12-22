import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { aiRateLimit } from "@/lib/api-guard";
import { createServiceClient } from "@/lib/opportunity/admin";
import { mergeSiteCommerce } from "@/lib/create/site-commerce";
import { yandeChat, yandeConfigured } from "@/lib/yande/gateway";
import { sanitizeApiError } from "@/lib/sanitize-error";
import {
  assistantWhatsAppHref,
  deliverAssistantMessageToMailbox,
  matchDepartmentRoute,
  messageNeedsOwnerAttention,
  resolveAssistantMailbox,
} from "@/lib/shop/assistant";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ subdomain: string }> };

const postSchema = z.object({
  sessionId: z.string().uuid(),
  message: z.string().trim().min(1).max(2000),
  visitorName: z.string().trim().max(120).optional().default(""),
  visitorContact: z.string().trim().max(160).optional().default(""),
});

async function liveShopProject(subdomain: string) {
  const admin = createServiceClient();
  if (!admin) return { error: NextResponse.json({ error: "Service unavailable." }, { status: 503 }) };
  const { data: live } = await admin
    .from("deployments")
    .select("project_id")
    .eq("subdomain", subdomain)
    .eq("status", "live")
    .maybeSingle();
  if (!live?.project_id) {
    return { error: NextResponse.json({ error: "Site is not live." }, { status: 404 }) };
  }
  const { data: project } = await admin
    .from("projects")
    .select("id, owner_id, business_id, title, seo")
    .eq("id", live.project_id)
    .maybeSingle();
  if (!project) {
    return { error: NextResponse.json({ error: "Site is not live." }, { status: 404 }) };
  }
  return { admin, project };
}

/** Load up to 20 real active products so Yande answers from this shop's actual catalog, never invented items. */
async function loadCatalogContext(admin: NonNullable<ReturnType<typeof createServiceClient>>, projectId: string) {
  const { data } = await admin
    .from("project_products")
    .select("name, description, price_label")
    .eq("project_id", projectId)
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .limit(20);
  if (!data?.length) return "This shop has not listed any products with Yande yet.";
  return data
    .map((p) => `- ${p.name}${p.price_label ? ` (${p.price_label})` : ""}${p.description ? `: ${p.description.slice(0, 160)}` : ""}`)
    .join("\n");
}

/** Yande customer-service widget: answers from the real catalog, forwards what needs the owner. */
export async function POST(req: NextRequest, { params }: Params) {
  const limited = aiRateLimit(req);
  if (limited) return limited;

  const { subdomain: raw } = await params;
  const subdomain = raw.trim().toLowerCase();

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const parsed = postSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid message.", issues: parsed.error.flatten() }, { status: 400 });
  }

  const live = await liveShopProject(subdomain);
  if ("error" in live) return live.error;
  const { admin, project } = live;

  const commerce = mergeSiteCommerce((project.seo as { commerce?: unknown } | null)?.commerce);
  if (!commerce.assistantEnabled) {
    return NextResponse.json({ error: "This shop has not turned on the Yande assistant." }, { status: 404 });
  }
  if (!yandeConfigured()) {
    return NextResponse.json({ error: "Yande is not configured on this server yet." }, { status: 503 });
  }

  const shopName = (project.title as string) || "This shop";
  const { sessionId, message, visitorName, visitorContact } = parsed.data;

  const { data: visitorRow } = await admin
    .from("shop_assistant_messages")
    .insert({
      project_id: project.id,
      session_id: sessionId,
      role: "visitor",
      content: message,
      visitor_name: visitorName,
      visitor_contact: visitorContact,
    })
    .select("id")
    .single();

  const catalog = await loadCatalogContext(admin, project.id as string);

  // Prior turns in this session, oldest first, so Yande keeps context.
  const { data: historyRows } = await admin
    .from("shop_assistant_messages")
    .select("role, content")
    .eq("project_id", project.id)
    .eq("session_id", sessionId)
    .order("created_at", { ascending: true })
    .limit(20);

  const transcript = (historyRows ?? [])
    .map((row) => `${row.role === "visitor" ? "Customer" : "Yande"}: ${row.content}`)
    .join("\n");

  const systemPrompt = `You are Yande, acting as a helpful customer-service assistant for the Kebu shop "${shopName}". ${commerce.assistantGreeting ? `Shop owner's note to customers: ${commerce.assistantGreeting}` : ""}
Answer only from this shop's real catalog below — never invent products, prices, stock levels, order status or policies you don't actually know:
${catalog}
If the customer wants something only the owner can do (a refund, a custom order, a complaint, speaking to a human), say plainly that you're forwarding it to the shop owner and that they'll follow up — do not promise a timeline you don't know. Keep replies short (2-4 sentences), friendly, and in the customer's language when they write in French or another language.`;

  let reply: string;
  try {
    const result = await yandeChat({
      feature: "shop_assistant_widget",
      userId: null,
      systemPrompt,
      userMessage: transcript ? `${transcript}\nCustomer: ${message}` : message,
      maxTokens: 500,
      timeoutMs: 30_000,
    });
    reply = result.reply || "Sorry, I couldn't put together an answer just now — try rephrasing, or ask to speak with the owner.";
  } catch (error) {
    return NextResponse.json(
      { error: sanitizeApiError(error instanceof Error ? error.message : undefined, "Yande could not answer right now.") },
      { status: 503 },
    );
  }

  await admin.from("shop_assistant_messages").insert({
    project_id: project.id,
    session_id: sessionId,
    role: "assistant",
    content: reply,
  });

  // Escalation: forward to the owner's configured channel(s) — real delivery only.
  let forwarded = false;
  let whatsappHref: string | null = null;
  const needsOwner = messageNeedsOwnerAttention(message, commerce.assistantEscalationKeywords);

  if (needsOwner) {
    const channel = commerce.assistantForwardChannel;
    const subject = `Visitor message — ${shopName}`;
    const bodyText = [
      visitorName ? `From: ${visitorName}` : "From: a site visitor",
      visitorContact ? `Contact: ${visitorContact}` : "Contact: not given",
      "",
      message,
      "",
      `— forwarded by Yande from ${shopName}'s live site`,
    ].join("\n");

    let mailboxId: string | null = null;
    let mailboxAddress: string | null = null;

    if (channel === "email" || channel === "both") {
      const routedMailboxId =
        matchDepartmentRoute(message, commerce.assistantDepartmentRoutes) ?? (commerce.assistantMailboxId || null);
      const mailbox = await resolveAssistantMailbox(admin, {
        businessId: (project.business_id as string | null) ?? null,
        ownerId: project.owner_id as string,
        preferredMailboxId: routedMailboxId,
      });
      if (mailbox) {
        const delivered = await deliverAssistantMessageToMailbox(admin, {
          mailbox,
          shopName,
          subject,
          bodyText,
          visitorContact,
        });
        if (delivered.ok) {
          forwarded = true;
          mailboxId = mailbox.id;
          mailboxAddress = mailbox.address;
        }
      }
    }

    if (channel === "whatsapp" || channel === "both") {
      const ownerPhone = commerce.assistantWhatsApp || commerce.merchantWhatsApp;
      whatsappHref = assistantWhatsAppHref(ownerPhone, bodyText);
      if (whatsappHref) forwarded = true;
    }

    if (forwarded && visitorRow?.id) {
      await admin
        .from("shop_assistant_messages")
        .update({
          forwarded: true,
          forwarded_channel: channel,
          forwarded_mailbox_id: mailboxId,
        })
        .eq("id", visitorRow.id);

      await admin.from("shop_owner_notifications").insert({
        project_id: project.id,
        owner_id: project.owner_id,
        kind: "message",
        title: `Yande forwarded a visitor message — ${shopName}`,
        body: message.slice(0, 400),
        href: whatsappHref ?? (mailboxAddress ? `/mail` : `/shop/${project.id}?tab=messages`),
      });
    }
  }

  return NextResponse.json({
    reply,
    forwarded,
    whatsappHref,
  });
}
