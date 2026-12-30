import { createHash } from "node:crypto";
import { sendCampaignEmail } from "@/lib/email/send-campaign";
import { requireUser } from "@/lib/create/auth";
import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { registrationIdentityDigest } from "@/lib/create/registration-identity";
import { registrationConfirmationCode } from "@/lib/create/space-registration";
import { sendRegistrationPassEmail } from "@/lib/create/registration-email";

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
    receipt: z.uuidv4().optional(),
    account: z.literal(true).optional(),
    emailConfirmation: z.uuidv4().optional(),
    answers: answers.optional(),
  })
  .strict()
  .refine(input => !!input.receipt !== !!input.account)
  .refine(input => !input.account || input.event === "kd001")
  .refine(input => !input.emailConfirmation || (input.account && !input.answers))
  .refine(input => input.event !== "kd001" || !input.answers ||
    (Object.keys(input.answers).length === 1 && !!input.answers.name && input.answers.name.length <= 80));


const json = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const unavailable = () => json({ error: "Cannot reach the registration desk. Please retry." }, 503);

function sameAnswers(stored: Record<string, string>, supplied: Record<string, string>) {
  return Object.keys(stored).length === Object.keys(supplied).length &&
    Object.entries(supplied).every(([key, value]) => stored[key] === value);
}

export async function POST(req: Request) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  const parsed = payload.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Check your details and try again." }, 400);
  const { event, receipt, answers: values } = parsed.data;
  // Keep guest receipt hashes compatible. Account identities have a separate
  // domain that can never be supplied through the UUID-only guest endpoint.
  let identity = receipt?.toLowerCase();
  let recipient: string | undefined;
  if (parsed.data.account) {
    const auth = await requireUser();
    if ("error" in auth) return auth.error;
    identity = "account:" + auth.user.id;
    if (parsed.data.emailConfirmation) {
      const {data, error} = await auth.supabase.auth.getUser();
      if (error || !data.user?.email_confirmed_at || data.user.id !== auth.user.id || !data.user.email)
        return json({error:"Verify your account email before requesting a confirmation."},403);
      recipient = data.user.email;
    }
  }
  if (!identity) return json({ error: "Choose a registration method." }, 400);
  const key = { event_key: event, receipt_digest: createHash("sha256").update(identity).digest("hex") };
  const columns = "id,answers,verification_id,revoked_at";
  try {
    const db = createAdminClient();
    const { data: link, error: linkError } = await db
      .from("complimentary_registration_receipts").select("registration_id").match(key).maybeSingle();
    if (linkError) return unavailable();
    let registration;
    if (link) {
      const result = await db.from("complimentary_registrations").select(columns)
        .match({ id: link.registration_id, event_key: event }).maybeSingle();
      if (result.error) return unavailable();
      registration = result.data;
    } else if (values) {
      // Signed-in KD001 passes are scoped to the account. Guest KD001 passes keep
      // their existing receipt boundary. Generic events retain cross-session dedup.
      const identityDigest = event === "kd001" ? key.receipt_digest : registrationIdentityDigest(event, values);
      const inserted = await db.from("complimentary_registrations")
        .upsert({ event_key: event, identity_digest: identityDigest, answers: values },
          { onConflict: "event_key,identity_digest", ignoreDuplicates: true })
        .select(columns).maybeSingle();
      if (inserted.error) return unavailable();
      registration = inserted.data;
      if (!registration) {
        const existing = await db.from("complimentary_registrations").select(columns)
          .match({ event_key: event, identity_digest: identityDigest }).maybeSingle();
        if (existing.error) return unavailable();
        registration = existing.data;
      }
      if (!registration || registration.revoked_at) return json({ error: "Pass not found." }, 404);
      if (!sameAnswers(registration.answers as Record<string, string>, values))
        return json({ error: "Receipt already used." }, 409);
      const linked = await db.from("complimentary_registration_receipts")
        .upsert({ ...key, registration_id: registration.id },
          { onConflict: "event_key,receipt_digest", ignoreDuplicates: true });
      if (linked.error) return unavailable();
      const current = await db.from("complimentary_registration_receipts")
        .select("registration_id").match(key).maybeSingle();
      if (current.error) return unavailable();
      if (current.data?.registration_id !== registration.id)
        return json({ error: "Receipt already used." }, 409);
      const stored = registration.answers as Record<string, string>;
      if (event !== "kd001" && inserted.data && stored.email?.includes("@")) {
        await sendRegistrationPassEmail({
          to: stored.email,
          event,
          confirmationCode: registrationConfirmationCode(stored),
          values: stored,
        }).catch(() => undefined);
      }
    }
    if (!registration || registration.revoked_at) return json({ error: "Pass not found." }, 404);
    const stored = registration.answers as Record<string, string>;
    if (values && !sameAnswers(stored, values)) return json({ error: "Receipt already used." }, 409);
    if (recipient) {
      const verification = z.uuidv4().parse(registration.verification_id);
      if (parsed.data.emailConfirmation !== verification) return json({error:"Reopen your account pass first."},409);
      const from = process.env.RESEND_FROM_EMAIL?.trim();
      const base = process.env.NEXT_PUBLIC_APP_URL;
      const failed = () => json({error:"Email unavailable. Your pass is still available for download."},503);
      if (!from || !base || !base.startsWith("https://") || !process.env.RESEND_API_KEY) return failed();
      // Never derive a recipient, link origin or message body from submitted fields.
      const link = new URL("/api/create/registrations",new URL(base).origin);
      link.searchParams.set("event",event);
      link.searchParams.set("verify",verification);
      const message = "Your complimentary KD001 virtual cabin registration is confirmed. Sign in and choose Find my account pass to download your PDF. This is not a travel ticket or physical admission.";
      const sent = await sendCampaignEmail({
        to: recipient, from, subject:"KD001 virtual cabin confirmation",
        text:message + "\n" + link.href,
        html:`<p>${message}</p><p><a href="${link.href.replaceAll("&","&amp;")}">Verify virtual registration</a></p>`,
        idempotencyKey:"registration-" + verification,
      }).catch(() => false);
      return sent ? json({accepted:true},202) : failed();
    }
    const response = json(stored);
    response.headers.set("X-Kebu-Verification", z.uuidv4().parse(registration.verification_id));
    return response;
  } catch {
    return unavailable();
  }
}

// Deliberately no passenger data, receipt, or access grant in the public response.
export async function GET(req: Request) {
  const blocked = builderRateLimit(req);
  if (blocked) return blocked;
  const url = new URL(req.url);
  const id = z.uuidv4().safeParse(url.searchParams.get("verify"));
  const message = (text: string, status: number) => new Response(text, { status,
    headers: { "Cache-Control": "private, no-store", "Content-Type": "text/plain; charset=utf-8",
      "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex" } });
  const event = url.searchParams.get("event");
  if (!id.success || !event || !/^[a-z0-9][a-z0-9-]{0,79}$/i.test(event)) return message("Invalid registration link.", 400);
  try {
    const { data, error } = await createAdminClient().from("complimentary_registrations")
      .select("verification_id").match({ event_key: event, verification_id: id.data })
      .is("revoked_at", null).maybeSingle();
    if (error) return unavailable();
    return data ? message(event === "kd001" ? "KD001 virtual cabin registration confirmed. No travel or physical entry rights." : "Registration confirmed.", 200)
      : message("Registration unavailable or revoked.", 404);
  } catch { return unavailable(); }
}
