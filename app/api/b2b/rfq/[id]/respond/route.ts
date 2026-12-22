import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { respondRfqSchema } from "@/lib/b2b/rfq";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Counter, accept or decline an open RFQ negotiation. Whose turn it is, and
 * every other rule (role, party membership, open status), is enforced inside
 * public.askaan_respond_rfq — this route just maps its errors to HTTP status. */
export async function POST(req: NextRequest, { params }: Params) {
  const csrf = assertSameOriginMutation(req);
  if (csrf) return csrf;

  const { id: threadId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = respondRfqSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input.", issues: parsed.error.flatten() }, { status: 400 });
  }
  const input = parsed.data;

  const { data: messageId, error } = await supabase.rpc("askaan_respond_rfq", {
    p_acting_business: input.actingBusinessId,
    p_thread: threadId,
    p_action: input.action,
    p_quantity: input.quantity ?? null,
    p_unit: input.unit || null,
    p_target_price_minor: input.targetPriceMinor ?? null,
    p_currency: input.currency || "XOF",
    p_terms: input.terms || null,
    p_note: input.note || null,
  });

  if (error) {
    const message = sanitizeApiError(error.message, "");
    if (message.includes("Not an active member")) {
      return NextResponse.json({ error: "Not an active member of that business." }, { status: 403 });
    }
    if (message.includes("Negotiation not found")) {
      return NextResponse.json({ error: "Negotiation not found, or already closed." }, { status: 404 });
    }
    if (message.includes("Waiting on the other business")) {
      return NextResponse.json({ error: "Waiting on the other business to respond." }, { status: 409 });
    }
    if (message.includes("needs quantity")) {
      return NextResponse.json({ error: "A counter-offer needs quantity, target price and terms." }, { status: 400 });
    }
    return NextResponse.json({ error: sanitizeApiError(message, "Could not send the response.") }, { status: 500 });
  }

  return NextResponse.json({ messageId }, { status: 201 });
}
