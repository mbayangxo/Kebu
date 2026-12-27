import { createHash } from "node:crypto";
import { requireUser } from "@/lib/create/auth";
import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { createAdminClient } from "@/lib/supabase/admin";

const answers = z.object({ name: z.string().trim().min(1).max(80).regex(/^[^\p{Cc}\p{Cf}]+$/u) }).strict();
const payload = z.object({event: z.literal("kd001"), receipt: z.uuidv4().optional(), account: z.literal(true).optional(), answers: answers.optional()}).strict().refine(input => !!input.receipt !== !!input.account);
const json = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const unavailable = () => json({ error: "Cannot reach the registration desk. Please retry." }, 503);

export async function POST(req: Request) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  const parsed = payload.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Check the passenger name and try again." }, 400);
  const { event, receipt, answers: values } = parsed.data;
  // Keep guest receipt hashes compatible. Account identities have a separate
  // domain that can never be supplied through the UUID-only guest endpoint.
  let identity = receipt?.toLowerCase();
  if (parsed.data.account) {
    const auth = await requireUser();
    if ("error" in auth) return auth.error;
    identity = "account:" + auth.user.id;
  }
  if (!identity) return json({ error: "Choose a registration method." }, 400);
  const key = { event_key: event, receipt_digest: createHash("sha256").update(identity).digest("hex") };
  try {
    const db = createAdminClient();
    if (values) {
      const { error } = await db.from("complimentary_registrations")
        .upsert({ ...key, answers: values }, { onConflict: "event_key,receipt_digest", ignoreDuplicates: true });
      if (error) return unavailable();
    }
    const { data, error } = await db.from("complimentary_registrations").select("answers,verification_id,revoked_at").match(key).maybeSingle();
    if (error) return unavailable();
    if (!data || data.revoked_at) return json({ error: "Pass not found." }, 404);
    const stored = answers.parse(data.answers);
    if (values && stored.name !== values.name) return json({ error: "Receipt already used." }, 409);
    const response = json(stored);
    response.headers.set("X-Kebu-Verification", z.uuidv4().parse(data.verification_id));
    return response;
  } catch { return unavailable(); }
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
  if (!id.success || url.searchParams.get("event") !== "kd001") return message("Invalid registration link.", 400);
  try {
    const { data, error } = await createAdminClient().from("complimentary_registrations")
      .select("verification_id").match({ event_key: "kd001", verification_id: id.data })
      .is("revoked_at", null).maybeSingle();
    if (error) return unavailable();
    return data ? message("KD001 virtual cabin registration confirmed. No travel or physical entry rights.", 200)
      : message("Registration unavailable or revoked.", 404);
  } catch { return unavailable(); }
}
