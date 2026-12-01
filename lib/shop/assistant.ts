import type { SupabaseClient } from "@supabase/supabase-js";
import { canonicalAddress, mailThreadIdentity } from "@/lib/mail/threading";
import { normalizeWhatsAppPhone } from "@/lib/create/site-commerce";
import type { SiteCommerce } from "@/lib/create/site-commerce";

export type AssistantMailbox = {
  id: string;
  address: string;
  display_name: string;
  business_id: string | null;
};

/**
 * Case-insensitive substring match against the owner's configured escalation
 * phrases. Deliberately simple and auditable — no ML intent classifier, so
 * the merchant can always see exactly why a message did or didn't forward.
 */
export function messageNeedsOwnerAttention(message: string, keywordsCsv: string): boolean {
  const text = message.toLowerCase();
  const keywords = keywordsCsv
    .split(",")
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);
  return keywords.some((k) => text.includes(k));
}

/**
 * First department-route keyword that matches the message, mapped to its
 * mailbox id. Returns null when no route matches (caller falls back to the
 * shop's default assistantMailboxId).
 */
export function matchDepartmentRoute(
  message: string,
  routes: SiteCommerce["assistantDepartmentRoutes"],
): string | null {
  const text = message.toLowerCase();
  for (const route of routes) {
    if (route.keyword.trim() && text.includes(route.keyword.trim().toLowerCase())) {
      return route.mailboxId;
    }
  }
  return null;
}

/**
 * Resolve the real mailbox a forwarded visitor message should land in:
 * 1. an explicit, still-active mailbox id (department route match, or the
 *    shop's configured default),
 * 2. else the business's first active mailbox,
 * 3. else the project owner's personal Kebu Mail mailbox.
 * Returns null only when none of these exist — never fabricates a mailbox.
 */
export async function resolveAssistantMailbox(
  admin: SupabaseClient,
  opts: { businessId: string | null; ownerId: string; preferredMailboxId: string | null },
): Promise<AssistantMailbox | null> {
  if (opts.preferredMailboxId) {
    const { data } = await admin
      .from("mailboxes")
      .select("id, address, display_name, business_id")
      .eq("id", opts.preferredMailboxId)
      .eq("is_active", true)
      .maybeSingle();
    if (data) return data as AssistantMailbox;
  }

  if (opts.businessId) {
    const { data } = await admin
      .from("mailboxes")
      .select("id, address, display_name, business_id")
      .eq("business_id", opts.businessId)
      .eq("is_active", true)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (data) return data as AssistantMailbox;
  }

  const { data: personal } = await admin
    .from("mailboxes")
    .select("id, address, display_name, business_id")
    .eq("owner_user_id", opts.ownerId)
    .eq("mailbox_type", "personal")
    .eq("is_active", true)
    .maybeSingle();
  return (personal as AssistantMailbox | null) ?? null;
}

/**
 * Deliver a visitor's forwarded message straight into the resolved mailbox's
 * real Kebu Mail inbox — the same mail_threads/mail_messages tables the owner
 * already reads in their Mail client, inserted with the service-role client
 * exactly like app/api/mail/inbound/resend/route.ts does for real external
 * mail. No Resend/SMTP credential is needed: this is Kebu-internal delivery,
 * not an outbound send.
 */
export async function deliverAssistantMessageToMailbox(
  admin: SupabaseClient,
  opts: {
    mailbox: AssistantMailbox;
    shopName: string;
    subject: string;
    bodyText: string;
    visitorContact: string;
  },
): Promise<{ ok: true; messageId: string } | { ok: false; error: string }> {
  const from = opts.visitorContact
    ? canonicalAddress(opts.visitorContact)
    : `visitor@${opts.shopName.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40) || "shop"}.kebu-widget.invalid`;

  const identity = mailThreadIdentity({
    subject: opts.subject,
    mailboxAddress: opts.mailbox.address,
    otherAddresses: [from],
  });

  const { data: existingThread } = await admin
    .from("mail_threads")
    .select("id")
    .eq("mailbox_id", opts.mailbox.id)
    .eq("normalized_subject", identity.normalizedSubject)
    .eq("participant_key", identity.participantKey)
    .order("last_message_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let threadId = existingThread?.id as string | undefined;
  if (!threadId) {
    const { data: created, error } = await admin
      .from("mail_threads")
      .insert({
        mailbox_id: opts.mailbox.id,
        subject: opts.subject || "(no subject)",
        normalized_subject: identity.normalizedSubject,
        participant_key: identity.participantKey,
      })
      .select("id")
      .single();
    if (error || !created) return { ok: false, error: "Could not open a mail thread for this mailbox." };
    threadId = created.id as string;
  }

  const { data: message, error: msgError } = await admin
    .from("mail_messages")
    .insert({
      mailbox_id: opts.mailbox.id,
      thread_id: threadId,
      direction: "inbound",
      folder: "inbox",
      from_address: from,
      to_addresses: [opts.mailbox.address],
      cc_addresses: [],
      subject: opts.subject,
      body_text: opts.bodyText,
      status: "received",
    })
    .select("id")
    .single();
  if (msgError || !message) return { ok: false, error: "Could not deliver the forwarded message." };

  await admin
    .from("mail_threads")
    .update({ subject: opts.subject || "(no subject)", last_message_at: new Date().toISOString() })
    .eq("id", threadId);

  return { ok: true, messageId: message.id as string };
}

/** wa.me deep link the owner taps to open WhatsApp with the forwarded message prefilled. */
export function assistantWhatsAppHref(ownerPhone: string, text: string): string | null {
  const phone = normalizeWhatsAppPhone(ownerPhone);
  if (phone.length < 8) return null;
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}
