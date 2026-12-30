import { createHash } from "node:crypto";
import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { registrationIdentityDigest } from "@/lib/create/registration-identity";
import { registrationConfirmationCode } from "@/lib/create/space-registration";
import { sendRegistrationPassEmail } from "@/lib/create/registration-email";

/**
 * Generic across any business/event using the complimentary
 * registration primitive (ledger D26) — `event` is any capability's own
 * free-form scope string (not only K-Direction's "kd001"), `answers` is
 * whatever fields that business configured via `RegistrationField[]`
 * (lib/create/space-registration.ts), not a fixed {name} shape.
 * K-Direction's own cabin flow still sends exactly {event:"kd001",
 * answers:{name}} unchanged — this only widens what the route accepts,
 * it does not change that call site's behaviour.
 */
const fieldValue = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/^[^\p{Cc}\p{Cf}]+$/u);
const answers = z
  .record(z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/i), fieldValue)
  .refine((v) => Object.keys(v).length > 0 && Object.keys(v).length <= 32, "Too many fields.")
  .refine((v) => JSON.stringify(v).length <= 4000, "Registration is too large.");
const payload = z
  .object({
    event: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/i),
    receipt: z.uuidv4(),
    answers: answers.optional(),
  })
  .strict();

const json = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const unavailable = () => json({ error: "Cannot reach the registration desk. Please retry." }, 503);

/**
 * Submit or reopen a complimentary registration.
 *
 * Identity vs. receipt (ledger D26/D27 follow-up — real cross-session
 * dedup, not just a per-browser secret): `identity_digest` is computed
 * here, server-side, from the submitted `answers` themselves, and is
 * the real "one canonical row per registrant" boundary
 * (complimentary_registrations is unique on (event_key,
 * identity_digest)) — any device that presents the same values
 * converges on the same row instead of creating a duplicate. `receipt`
 * stays the private, random, per-device bearer secret the client holds
 * (never derivable from the public answers), now linking to that
 * canonical row via complimentary_registration_receipts instead of
 * owning its own row — the already-audited property that this secret
 * never appears on the visible pass is unchanged.
 */
export async function POST(req: Request) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  const parsed = payload.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Check your details and try again." }, 400);
  const { event, receipt, answers: values } = parsed.data;
  const receiptDigest = createHash("sha256").update(receipt).digest("hex");

  try {
    const db = createAdminClient();

    if (values) {
      const identityDigest = registrationIdentityDigest(event, values);
      const { data: reg, error: upsertErr } = await db
        .from("complimentary_registrations")
        .upsert(
          { event_key: event, identity_digest: identityDigest, answers: values },
          { onConflict: "event_key,identity_digest" },
        )
        .select("id, answers")
        .single();
      if (upsertErr || !reg) return unavailable();

      const { data: existingLink, error: linkReadErr } = await db
        .from("complimentary_registration_receipts")
        .select("registration_id")
        .match({ event_key: event, receipt_digest: receiptDigest })
        .maybeSingle();
      if (linkReadErr) return unavailable();
      // Same "receipt already used" protection the original single-table
      // design had — a receipt can never be reassigned to a different
      // identity once linked.
      if (existingLink && existingLink.registration_id !== reg.id) {
        return json({ error: "Receipt already used." }, 409);
      }
      if (!existingLink) {
        const { error: linkErr } = await db
          .from("complimentary_registration_receipts")
          .insert({ event_key: event, receipt_digest: receiptDigest, registration_id: reg.id });
        if (linkErr) return unavailable();
      }

      const stored = reg.answers as Record<string, string>;
      // Optional, best-effort email delivery — only when this
      // registrant's own configured fields include a real `email`
      // field. Never required, and a failed send never fails the
      // registration itself (the registration already succeeded above).
      if (typeof stored.email === "string" && stored.email.includes("@")) {
        try {
          await sendRegistrationPassEmail({
            to: stored.email,
            event,
            confirmationCode: registrationConfirmationCode(stored),
            values: stored,
          });
        } catch {
          /* best-effort */
        }
      }
      return json(stored);
    }

    // Reopen: resolve via the receipt → canonical-registration link.
    const { data: link, error: linkLookupErr } = await db
      .from("complimentary_registration_receipts")
      .select("registration_id")
      .match({ event_key: event, receipt_digest: receiptDigest })
      .maybeSingle();
    if (linkLookupErr) return unavailable();
    if (!link) return json({ error: "Pass not found." }, 404);

    const { data: reg, error } = await db
      .from("complimentary_registrations")
      .select("answers")
      .eq("id", link.registration_id)
      .maybeSingle();
    if (error) return unavailable();
    if (!reg) return json({ error: "Pass not found." }, 404);
    return json(reg.answers as Record<string, string>);
  } catch {
    return unavailable();
  }
}
