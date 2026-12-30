import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { yandeConfigured, yandeStructured } from "@/lib/yande/gateway";
import { isAiEnabledForCaller } from "@/lib/yande/ai-independence";
import { boardDraftSchema } from "@/lib/studio/creative-director";

const briefSchema = z.strictObject({ brief: z.string().trim().min(1).max(3000) });
const plan = z.strictObject({
  title: z.string().trim().min(1).max(160),
  concept: z.string().trim().min(1).max(2000),
  colors: z.array(z.string().regex(/^#[0-9a-f]{6}$/i)).min(1).max(8),
  shots: z.array(z.string().trim().min(1).max(500)).min(1).max(12),
});
const json = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

// Generate an unsaved proposal. The existing boards endpoint owns all mutations.
export async function POST(req: Request) {
  const denied = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (denied) return denied;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const scope = await loadActiveWorkspaceScope(auth.supabase, auth.user.id);
  if (scope.activeBusinessId && !["founder","administrator","developer","designer"].includes(scope.role ?? ""))
    return json({ error: "You need board editing access in this workspace." }, 403);
  const input = briefSchema.safeParse(await req.json().catch(() => null));
  if (!input.success) return json({ error: "Describe the project in 1 to 3,000 characters." }, 400);
  if (!yandeConfigured()) return json({ error: "Yandé is offline. Your brief is still here." }, 503);
  const ai = await isAiEnabledForCaller({ supabase: auth.supabase, userId: auth.user.id, requireConfirmedPreference: true });
  if (!ai.enabled) return json({ error: "Confirm AI is enabled in Account settings to use Yandé." }, 403);
  try {
    const result = await yandeStructured({
      userId: auth.user.id, feature: "studio_creative_director_board",
      systemPrompt: "Develop an original creative direction from the supplied brief. Return title, concept, colors (hex codes), and an ordered list of concrete shots. Describe subject, framing, light and movement. Do not invent approvals, assets or URLs.",
      schema: plan, data: input.data, signal: req.signal, maxTokens: 2400,
    });
    const proposal = plan.parse(result.output);
    const draft = boardDraftSchema.parse({ title: proposal.title, items: [
      { kind: "concept", title: proposal.title, description: proposal.concept },
      { kind: "palette", colors: proposal.colors },
      ...proposal.shots.map(description => ({ kind: "shot", description })),
    ] });
    return json({ draft, creator: auth.user.id, workspace: scope.activeBusinessId ?? null });
  } catch {
    return json({ error: "Yandé could not prepare a valid board. Your brief is still here." }, 502);
  }
}
