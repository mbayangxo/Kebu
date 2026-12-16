import type { SupabaseClient } from "@supabase/supabase-js";
import { sendCampaignEmail } from "@/lib/email/send-campaign";

export type TransactionalKind = "order_received" | "payment_confirmed";

export type TransactionalEmail = {
  kind: TransactionalKind;
  /** One message per key, ever — e.g. `receipt:payment_confirmed:<orderId>`. */
  dedupeKey: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  fromName?: string;
  replyTo?: string | null;
  projectId?: string | null;
  orderId?: string | null;
};

/**
 * "test" (default): record in public.email_outbox only — nothing leaves Kebu.
 * "resend": also send through Resend; needs RESEND_API_KEY and RECEIPT_FROM_EMAIL.
 */
export function transactionalTransport(): "test" | "resend" {
  const wanted = process.env.EMAIL_TRANSPORT?.trim().toLowerCase();
  if (wanted === "resend" && process.env.RESEND_API_KEY?.trim() && process.env.RECEIPT_FROM_EMAIL?.trim()) {
    return "resend";
  }
  return "test";
}

export type TransactionalResult =
  | { ok: true; status: "captured" | "sent"; duplicate: false; id: string }
  | { ok: true; duplicate: true }
  | { ok: false; error: string };

/**
 * Exactly-once transactional send. The outbox row is claimed first (unique
 * dedupe_key); a second call with the same key is a no-op. Provider failures are
 * recorded on the row, never thrown — receipts must not break checkout or webhooks.
 */
export async function sendTransactionalEmail(admin: SupabaseClient, email: TransactionalEmail): Promise<TransactionalResult> {
  const transport = transactionalTransport();
  const { data: row, error } = await admin
    .from("email_outbox")
    .insert({
      kind: email.kind,
      dedupe_key: email.dedupeKey,
      project_id: email.projectId ?? null,
      order_id: email.orderId ?? null,
      to_email: email.to,
      subject: email.subject.slice(0, 200),
      html: email.html,
      text_body: email.text,
      transport,
      status: "captured",
    })
    .select("id")
    .maybeSingle();

  if (error) {
    if ((error as { code?: string }).code === "23505") return { ok: true, duplicate: true };
    return { ok: false, error: error.message };
  }
  const id = (row as { id: string } | null)?.id;
  if (!id) return { ok: false, error: "Outbox insert returned no row." };
  if (transport === "test") return { ok: true, status: "captured", duplicate: false, id };

  const sent = await sendCampaignEmail({
    to: email.to,
    from: process.env.RECEIPT_FROM_EMAIL!.trim(),
    fromName: email.fromName,
    replyTo: email.replyTo ?? undefined,
    subject: email.subject,
    html: email.html,
    text: email.text,
    idempotencyKey: email.dedupeKey,
  }).catch(() => false);

  await admin
    .from("email_outbox")
    .update(sent ? { status: "sent", sent_at: new Date().toISOString() } : { status: "failed", error: "Provider rejected the message." })
    .eq("id", id);
  return sent ? { ok: true, status: "sent", duplicate: false, id } : { ok: false, error: "Provider rejected the message." };
}
