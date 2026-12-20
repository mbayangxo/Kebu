import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { rowToRfqMessage, rowToRfqThread, waitingOnBusinessId, type RfqMessageRow, type RfqThreadRow } from "@/lib/b2b/rfq";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** One negotiation thread, full message history, in order. RLS already limits
 * this to the two party businesses — a non-party gets a clean 404, not a leak. */
export async function GET(_req: Request, { params }: Params) {
  const { id: threadId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const { data: thread, error: threadError } = await supabase
    .from("askaan_rfq_threads")
    .select("*")
    .eq("id", threadId)
    .maybeSingle();

  if (threadError) {
    return NextResponse.json(
      { error: threadError.message.includes("does not exist") ? "Apply the Askaan RFQ migration." : "Could not load negotiation." },
      { status: 500 },
    );
  }
  if (!thread) {
    return NextResponse.json({ error: "Negotiation not found." }, { status: 404 });
  }
  const threadRow = thread as RfqThreadRow;

  const { data: messages, error: messagesError } = await supabase
    .from("askaan_rfq_messages")
    .select("*")
    .eq("thread_id", threadId)
    .order("round_number", { ascending: true });

  if (messagesError) {
    return NextResponse.json({ error: "Could not load negotiation messages." }, { status: 500 });
  }

  const { data: businesses } = await supabase
    .from("businesses")
    .select("id, public_kebu_id, legal_name, trading_name, country_code")
    .in("id", [threadRow.buyer_business_id, threadRow.seller_business_id]);
  const businessMap = new Map((businesses ?? []).map((b) => [b.id, b]));

  // Which of the caller's own businesses, if any, is a real party here — drives
  // which reply form (buyer vs seller) the UI shows.
  const { data: memberships } = await supabase
    .from("business_members")
    .select("business_id, role")
    .eq("user_id", user.id)
    .eq("status", "active")
    .in("business_id", [threadRow.buyer_business_id, threadRow.seller_business_id]);

  const myBusinessIds = (memberships ?? []).map((m) => m.business_id);

  const reviews = threadRow.status === "accepted"
    ? await supabase.rpc("askaan_production_history", { p_thread: threadId })
    : null;
  const factory = reviews?.data?.[0]?.action === "release"
    ? await supabase.rpc("askaan_factory_progress", { p_thread: threadId })
    : null;
  return NextResponse.json({
    factory: factory?.error ? null : factory?.data ?? null,
    reviews: reviews?.error ? null : reviews?.data ?? null,
    thread: {
      ...rowToRfqThread(threadRow),
      buyer: businessMap.get(threadRow.buyer_business_id) ?? null,
      seller: businessMap.get(threadRow.seller_business_id) ?? null,
      waitingOnBusinessId: waitingOnBusinessId(threadRow),
    },
    messages: ((messages ?? []) as RfqMessageRow[]).map(rowToRfqMessage),
    myBusinessIds,
    myRoles: Object.fromEntries((memberships ?? []).map((m) => [m.business_id, m.role])),
  }, { headers: { "Cache-Control": "private, no-store" } });
}
