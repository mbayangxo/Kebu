import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { isActiveMember } from "@/lib/b2b/membership";
import { createRfqSchema, rowToRfqThread, type RfqThreadRow } from "@/lib/b2b/rfq";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

type BusinessSummary = {
  id: string;
  public_kebu_id: string;
  legal_name: string;
  trading_name: string | null;
};

async function attachCounterparties(
  supabase: Awaited<ReturnType<typeof createClient>>,
  threads: RfqThreadRow[],
  myBusinessId: string,
) {
  const counterpartyIds = Array.from(
    new Set(threads.map((t) => (t.buyer_business_id === myBusinessId ? t.seller_business_id : t.buyer_business_id))),
  );
  const { data: businesses } = counterpartyIds.length
    ? await supabase
        .from("businesses")
        .select("id, public_kebu_id, legal_name, trading_name")
        .in("id", counterpartyIds)
    : { data: [] as BusinessSummary[] };
  const map = new Map((businesses ?? []).map((b) => [b.id, b]));

  return threads.map((t) => {
    const counterpartyId = t.buyer_business_id === myBusinessId ? t.seller_business_id : t.buyer_business_id;
    return {
      ...rowToRfqThread(t),
      box: t.buyer_business_id === myBusinessId ? ("sent" as const) : ("received" as const),
      counterparty: map.get(counterpartyId) ?? null,
    };
  });
}

/** List RFQ negotiation threads for one of the caller's businesses — sent (as
 * buyer) or received (as seller). RLS further guarantees only real parties are
 * ever returned, this is just the box filter on top. */
export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const businessId = searchParams.get("business");
  const box = searchParams.get("box") === "received" ? "received" : "sent";

  if (!businessId) {
    return NextResponse.json({ error: "Missing ?business=<id>." }, { status: 400 });
  }
  if (!(await isActiveMember(supabase, businessId, user.id))) {
    return NextResponse.json({ error: "Not an active member of that business." }, { status: 403 });
  }

  const column = box === "sent" ? "buyer_business_id" : "seller_business_id";
  const { data, error } = await supabase
    .from("askaan_rfq_threads")
    .select("*")
    .eq(column, businessId)
    .order("updated_at", { ascending: false })
    .limit(100);

  if (error) {
    return NextResponse.json(
      { error: error.message.includes("does not exist") ? "Apply the Askaan RFQ migration." : "Could not load negotiations." },
      { status: 500 },
    );
  }

  const threads = await attachCounterparties(supabase, (data ?? []) as RfqThreadRow[], businessId);
  return NextResponse.json({ threads });
}

/** Buyer opens a new negotiation with a seller found in the Askaan directory. */
export async function POST(req: NextRequest) {
  const csrf = assertSameOriginMutation(req);
  if (csrf) return csrf;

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

  const parsed = createRfqSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input.", issues: parsed.error.flatten() }, { status: 400 });
  }
  const input = parsed.data;

  const { data: threadId, error } = await supabase.rpc("askaan_create_rfq", {
    p_buyer_business: input.buyerBusinessId,
    p_seller_kebu_id: input.sellerKebuId,
    p_product: input.product,
    p_quantity: input.quantity,
    p_unit: input.unit || null,
    p_target_price_minor: input.targetPriceMinor,
    p_currency: input.currency,
    p_terms: input.terms,
    p_note: input.note || null,
  });

  if (error) {
    const message = sanitizeApiError(error.message, "");
    if (message.includes("Not an active member")) {
      return NextResponse.json({ error: "Not an active member of the buyer business." }, { status: 403 });
    }
    if (message.includes("Seller business not found")) {
      return NextResponse.json({ error: "No business found with that Kebu ID." }, { status: 404 });
    }
    if (message.includes("own business")) {
      return NextResponse.json({ error: "Cannot send an RFQ to your own business." }, { status: 400 });
    }
    if (message.includes("duplicate key") || message.includes("askaan_rfq_one_open_thread")) {
      return NextResponse.json({ error: "There is already an open negotiation with this business for this product." }, { status: 409 });
    }
    return NextResponse.json({ error: sanitizeApiError(message, "Could not send the RFQ.") }, { status: 500 });
  }

  return NextResponse.json({ threadId }, { status: 201 });
}
