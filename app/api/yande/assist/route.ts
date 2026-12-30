import { type NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { rowToOpportunityProfile } from "@/lib/opportunity/intake-schema";
import { formatProfileForYande } from "@/lib/account/kebu-personalization";
import { createClient } from "@/lib/supabase/server";
import { aiRateLimit, clamp } from "@/lib/api-guard";
import { yandeChat, yandeConfigured } from "@/lib/yande/gateway";
import { AiDisabledError, assertAiEnabled } from "@/lib/yande/ai-independence";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  message: z.string().trim().min(1).max(2000),
  pathname: z.string().trim().max(200).optional(),
});

const YANDE_SYSTEM = `You are Yande — Kebu's AI assistant for African youth.

You help with: exploring Africa (Opportunity OS), learning what to build, Kebu Builder (websites/stores), Kebu Create, optional Kebu ID (business identity), B2B directory, domains, and next steps.

Rules:
- Many users are NOT starting a business yet — do not push registration or Kebu ID unless they want to build.
- Personal intake at /welcome teaches Kebu about the user — use that context when provided.
- Plain language. One clear next action. Short paragraphs.`;

export async function POST(req: NextRequest) {
  const limited = aiRateLimit(req);
  if (limited) return limited;

  if (!yandeConfigured()) {
    return NextResponse.json(
      { error: "Yande is not configured on this server yet (missing AI key)." },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid message." }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  try {
    await assertAiEnabled({ supabase, userId: user.id });
  } catch (e) {
    if (e instanceof AiDisabledError) {
      return NextResponse.json({ error: e.message, code: "AI_DISABLED" }, { status: 403 });
    }
    throw e;
  }

  let context = "";
  if (user) {
    const { count } = await supabase
      .from("business_members")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("status", "active");
    const { count: projectCount } = await supabase
      .from("projects")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", user.id);
    const { data: intakeRow } = await supabase
      .from("opportunity_profiles")
      .select("*")
      .eq("user_id", user.id)
      .maybeSingle();
    const personal = intakeRow ? formatProfileForYande(rowToOpportunityProfile(intakeRow)) : "Personal intake not completed — suggest /welcome (no business required).";
    context = `User signed in. Active business memberships: ${count ?? 0}. Website projects: ${projectCount ?? 0}. Personal profile: ${personal}`;
  } else {
    context = "User is not signed in. Suggest sign up — /welcome personalizes Kebu without requiring a business.";
  }

  const path = parsed.data.pathname ?? "/";
  const userMessage = `Page: ${path}\n${context}\n\nUser question:\n${parsed.data.message}`;

  try {
    const result = await yandeChat({
      feature: "chat_assistant",
      userId: user.id,
      systemPrompt: YANDE_SYSTEM,
      userMessage: clamp(userMessage, 4000),
      maxTokens: 1024,
    });
    return NextResponse.json({ reply: result.reply || "I could not answer that — try again in a moment." });
  } catch (err) {
    console.error("Yande AI request failed", err);
    return NextResponse.json({ error: "AI request failed." }, { status: 502 });
  }
}
