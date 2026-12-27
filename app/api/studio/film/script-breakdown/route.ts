import { z } from "zod";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { requireUser } from "@/lib/create/auth";
import { yandeConfigured, yandeStructured } from "@/lib/yande/gateway";
import { buildScriptIntelligenceSystemPrompt, scriptBreakdownProposalSchema } from "@/lib/studio/script-intelligence";

const json = (data: object, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
async function read(req: Request): Promise<unknown> { try { return await req.json(); } catch { return null; } }

const createPayload = z.object({ productionId: z.uuid().nullable(), scriptText: z.string().trim().min(1).max(60000) });

/**
 * Script Intelligence: Yandé analyzes the real script text into a structured
 * breakdown proposal, saved with status "proposed" — nothing in the real
 * hierarchy changes until a human calls .../[id]/accept.
 */
export async function POST(req: Request) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  if (!yandeConfigured()) return json({ error: "Yande is not connected to an AI provider in this environment." }, 503);
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const parsed = createPayload.safeParse(await read(req));
  if (!parsed.success) return json({ error: "Provide the real script text." }, 400);

  let proposal;
  try {
    const result = await yandeStructured({
      feature: "studio_script_intelligence",
      userId: auth.user.id,
      systemPrompt: buildScriptIntelligenceSystemPrompt(),
      schema: scriptBreakdownProposalSchema,
      data: { script: parsed.data.scriptText },
      maxTokens: 6000,
    });
    proposal = result.output;
  } catch {
    return json({ error: "Yandé couldn't break down this script right now. Try again in a moment." }, 502);
  }

  const scope = await loadActiveWorkspaceScope(auth.supabase, auth.user.id);
  const { data, error } = await auth.supabase
    .from("studio_script_breakdowns")
    .insert({
      production_id: parsed.data.productionId,
      script_text: parsed.data.scriptText,
      status: "proposed",
      proposal,
      owner_id: auth.user.id,
      business_id: scope.activeBusinessId,
    })
    .select("id,status,proposal")
    .single();
  if (error || !data) return json({ error: "The breakdown could not be saved." }, 422);
  return json({ breakdown: { id: data.id, status: data.status, proposal: data.proposal } }, 201);
}

export async function GET(req: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const productionId = new URL(req.url).searchParams.get("productionId");
  if (!productionId) return json({ error: "Provide productionId." }, 400);
  const scope = await loadActiveWorkspaceScope(auth.supabase, auth.user.id);
  let query = auth.supabase.from("studio_script_breakdowns").select("id,status,proposal,created_at").eq("production_id", productionId).order("created_at", { ascending: false }).limit(50);
  query = scope.activeBusinessId ? query.eq("business_id", scope.activeBusinessId) : query.is("business_id", null).eq("owner_id", auth.user.id);
  const { data, error } = await query;
  if (error) return json({ error: "Script breakdowns are unavailable in this environment." }, 503);
  return json({ breakdowns: data ?? [] });
}
