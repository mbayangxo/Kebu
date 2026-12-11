import { readCompanyJson } from "@/lib/company/read-request";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  assertAdminCookie,
  assertSameOriginMutation,
} from "@/lib/admin/assert-admin-cookie";
import { createServiceClient } from "@/lib/opportunity/admin";
const schema = z.object({
  businessId: z.uuid(),
  revision: z.iso.datetime({ offset: true }),
  decision: z.enum(["approved", "rejected", "suspended"]),
  registry: z.boolean(),
  recruiter: z.boolean(),
  office: z.boolean(),
  note: z.string().trim().min(20).max(2000),
});
export async function GET(req: Request) {
  if (!(await assertAdminCookie(req)))
    return NextResponse.json(
      { error: "Kebu Record sign-in required." },
      { status: 401 },
    );
  const db = createServiceClient();
  if (!db)
    return NextResponse.json(
      { error: "Review service unavailable." },
      { status: 503 },
    );
  const reports = await db
    .from("liguey_safety_reports")
    .select("id,business_id,message,created_at")
    .order("created_at", { ascending: false })
    .limit(100);
  if (reports.error)
    return NextResponse.json(
      { error: "Could not load safety reports." },
      { status: 503 },
    );
  const r = await db
    .from("business_employer_verifications")
    .select("*")
    .order("updated_at", { ascending: false })
    .limit(100);
  if (r.error)
    return NextResponse.json({ error: "Could not load reviews." }, { status: 503 });
  // Every past decision `liguey_review_employer` has recorded (immutable audit
  // trail — see migration 20261116015814). Only service_role can read this
  // table (no grant to authenticated at all), so this admin route is the only
  // place in the app that may ever surface it; reviewers need the history to
  // see what changed since a prior decision, not only the current snapshot.
  const history = await db
    .from("employer_review_events")
    .select("id,business_id,decision,note,registry_checked,recruiter_checked,office_checked,created_at")
    .order("created_at", { ascending: false })
    .limit(300);
  if (history.error)
    return NextResponse.json({ error: "Could not load review history." }, { status: 503 });
  return NextResponse.json(
    { reviews: r.data, reports: reports.data, history: history.data },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}
export async function POST(req: Request) {
  const blocked = assertSameOriginMutation(req);
  if (blocked) return blocked;
  if (!(await assertAdminCookie(req)))
    return NextResponse.json(
      { error: "Kebu Record sign-in required." },
      { status: 401 },
    );
  const parsed = schema.safeParse(await readCompanyJson(req));
  if (!parsed.success)
    return NextResponse.json(
      {
        error:
          "Complete the checks and record what you verified (20–2,000 characters).",
      },
      { status: 400 },
    );
  const db = createServiceClient();
  if (!db)
    return NextResponse.json(
      { error: "Review service unavailable." },
      { status: 503 },
    );
  const p = parsed.data,
    r = await db.rpc("liguey_review_employer", {
      p_business: p.businessId,
      p_revision: p.revision,
      p_status: p.decision,
      p_registry: p.registry,
      p_recruiter: p.recruiter,
      p_office: p.office,
      p_note: p.note,
    });
  return r.error || !r.data
    ? NextResponse.json(
        {
          error:
            "The review changed or required evidence is missing. Reload before deciding.",
        },
        { status: 409 },
      )
    : NextResponse.json({ reviewed: true });
}
