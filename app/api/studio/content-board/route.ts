import { z } from "zod";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { requireUser } from "@/lib/create/auth";
import { CONTENT_STATES, NEXT_CONTENT_STATE, contentDraft, contentWeek, type ContentCard, type ContentDraft } from "@/lib/studio/content-board";

const columns = "id,title,caption,channel,planned_date,design_id,video_id,handoff,status";
const json = (data: object, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
type DbCard = Omit<ContentCard, "date" | "designId" | "videoId"> & { planned_date: string; design_id: string | null; video_id: string | null };
function toCard(row: DbCard): ContentCard {
  const { planned_date, design_id, video_id, ...item } = row;
  return { ...item, date: planned_date, designId: design_id, videoId: video_id };
}
function toDraftRow(draft: ContentDraft) {
  const { date, designId, videoId, ...rest } = draft;
  return { ...rest, planned_date: date, design_id: designId, video_id: videoId };
}

async function read(req: Request): Promise<unknown> {
  try { return await req.json(); } catch { return null; }
}

export async function GET(req: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const day = z.iso.date().safeParse(new URL(req.url).searchParams.get("week"));
  if (!day.success) return json({ error: "Choose a valid week." }, 400);
  const scope = await loadActiveWorkspaceScope(auth.supabase, auth.user.id);
  const days = contentWeek(day.data);
  let query = auth.supabase.from("studio_content_cards").select(columns)
    .gte("planned_date", days[0]).lte("planned_date", days[6]).order("planned_date").order("id").limit(201);
  query = scope.activeBusinessId ? query.eq("business_id", scope.activeBusinessId) : query.is("business_id", null).eq("owner_id", auth.user.id);
  const { data, error } = await query;
  if (error) return json({ error: "The weekly board is unavailable in this environment." }, 503);
  return json({ items: (data ?? []).slice(0, 200).map(toCard), truncated: (data?.length ?? 0) > 200 });
}

export async function POST(req: Request) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const draft = contentDraft.safeParse(await read(req));
  if (!draft.success) return json({ error: "Check the title, date, and selected artwork or video." }, 400);
  const scope = await loadActiveWorkspaceScope(auth.supabase, auth.user.id);
  const { data, error } = await auth.supabase.from("studio_content_cards").insert({ ...toDraftRow(draft.data), owner_id: auth.user.id, business_id: scope.activeBusinessId }).select(columns).single();
  if (error || !data) return json({ error: "Draft could not be saved. Check workspace access and asset ownership." }, 422);
  return json({ item: toCard(data) }, 201);
}

const change = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("advance"), id: z.uuid(), expected: z.enum(CONTENT_STATES) }),
  z.strictObject({ action: z.literal("edit"), id: z.uuid(), draft: contentDraft }),
  z.strictObject({ action: z.literal("return-to-draft"), id: z.uuid() }),
]);

export async function PATCH(req: Request) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const parsed = change.safeParse(await read(req));
  if (!parsed.success) return json({ error: "Choose a valid board action." }, 400);
  const action = parsed.data;
  const scope = await loadActiveWorkspaceScope(auth.supabase, auth.user.id);
  const status = action.action === "advance" ? NEXT_CONTENT_STATE[action.expected] : "draft";
  if (action.action === "advance" && !status) return json({ error: "This post is already complete." }, 400);
  const values = action.action === "edit" ? toDraftRow(action.draft) : { status };
  const expected = action.action === "advance" ? action.expected : action.action === "edit" ? "draft" : "review";
  let query = auth.supabase.from("studio_content_cards").update(values).eq("id", action.id).eq("status", expected);
  query = scope.activeBusinessId ? query.eq("business_id", scope.activeBusinessId) : query.is("business_id", null).eq("owner_id", auth.user.id);
  const { data, error } = await query.select(columns).maybeSingle();
  if (error?.code === "42501") return json({ error: "Only a workspace administrator can approve a business post." }, 403);
  if (error || !data) return json({ error: "The card could not be changed. Reload the board or check its asset and status." }, 409);
  return json({ item: toCard(data) });
}
