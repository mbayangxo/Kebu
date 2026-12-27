import { createHash } from "node:crypto";
import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { createAdminClient } from "@/lib/supabase/admin";

const answers = z.object({ name: z.string().trim().min(1).max(80).regex(/^[^\p{Cc}\p{Cf}]+$/u) }).strict();
const payload = z.object({event: z.literal("kd001"), receipt: z.uuidv4(), answers: answers.optional()}).strict();
const json = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const unavailable = () => json({ error: "Cannot reach the registration desk. Please retry." }, 503);

export async function POST(req: Request) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  const parsed = payload.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Check the passenger name and try again." }, 400);
  const { event, receipt, answers: values } = parsed.data;
  const key = { event_key: event, receipt_digest: createHash("sha256").update(receipt).digest("hex") };
  try {
    const db = createAdminClient();
    if (values) {
      const { error } = await db.from("complimentary_registrations")
        .upsert({ ...key, answers: values }, { onConflict: "event_key,receipt_digest", ignoreDuplicates: true });
      if (error) return unavailable();
    }
    const { data, error } = await db.from("complimentary_registrations").select("answers").match(key).maybeSingle();
    if (error) return unavailable();
    if (!data) return json({ error: "Pass not found." }, 404);
    const stored = answers.parse(data.answers);
    if (values && stored.name !== values.name) return json({ error: "Receipt already used." }, 409);
    return json(stored);
  } catch { return unavailable(); }
}
