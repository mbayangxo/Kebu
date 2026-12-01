import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { createServiceClient } from "@/lib/opportunity/admin";
import { builderRateLimit } from "@/lib/api-guard";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";

export const dynamic = "force-dynamic";

const createChannelSchema = z.object({
  action: z.literal("create_channel"),
  name: z.string().trim().min(1).max(80),
  businessId: z.string().uuid().nullable().optional(),
});

const sendMessageSchema = z.object({
  action: z.literal("send_message"),
  channelId: z.string().uuid(),
  body: z.string().trim().min(1).max(5000),
});

/** Start (or find the existing) 1:1 conversation with an accepted connection. */
const startDirectSchema = z.object({
  action: z.literal("start_direct_channel"),
  otherUserId: z.string().uuid(),
});

const bodySchema = z.discriminatedUnion("action", [createChannelSchema, sendMessageSchema, startDirectSchema]);

/**
 * Resolve display name/avatar for a set of user ids via the service-role
 * client. The normal RLS'd client can only ever read the signed-in user's
 * own user_profiles row (`using (auth.uid() = id)` — confirmed directly
 * against the hosted schema, not assumed), so this was already required
 * to show a business-channel co-member's name and was silently broken
 * before: `author.name`/`avatar_url` for anyone but yourself resolved to
 * nothing. Same bypass app/api/people/connections/route.ts already uses
 * for exactly this reason.
 */
async function profilesById(ids: string[]) {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map<string, { id: string; name: string | null; avatar_url: string | null }>();
  const admin = createServiceClient();
  if (!admin) return new Map();
  const { data } = await admin.from("user_profiles").select("id, name, avatar_url").in("id", unique);
  return new Map((data ?? []).map((row) => [row.id, row]));
}

export async function GET(req: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const url = new URL(req.url);
  const channelId = url.searchParams.get("channelId");
  const businessId = url.searchParams.get("businessId");
  const personal = url.searchParams.get("personal") === "1";

  if (channelId) {
    if (!/^[0-9a-f-]{36}$/i.test(channelId)) return NextResponse.json({ error: "Invalid channel." }, { status: 400 });
    const { data, error } = await supabase
      .from("space_messages")
      .select("id, channel_id, author_id, body, created_at")
      .eq("channel_id", channelId)
      .order("created_at", { ascending: true })
      .limit(300);
    if (error) return NextResponse.json({ error: "Could not load messages." }, { status: 500 });

    const authorIds = [...new Set((data ?? []).map((row) => row.author_id))];
    const byId = await profilesById(authorIds);
    return NextResponse.json({ messages: data ?? [], profiles: [...byId.values()] });
  }

  let channelsQuery = supabase
    .from("space_channels")
    .select("id, created_by, business_id, kind, name, created_at, updated_at")
    .order("updated_at", { ascending: false })
    .limit(100);
  if (businessId) channelsQuery = channelsQuery.eq("business_id", businessId);
  else if (personal) channelsQuery = channelsQuery.in("kind", ["personal", "direct"]);
  const { data, error } = await channelsQuery;
  if (error) return NextResponse.json({ error: error.message.includes("space_channels") ? "Apply space chat migration." : "Could not load chat." }, { status: 500 });

  const channels = data ?? [];
  const directIds = channels.filter((channel) => channel.kind === "direct").map((channel) => channel.id);
  let otherByChannel = new Map<string, { id: string; name: string | null; avatar_url: string | null }>();
  if (directIds.length) {
    const { data: participantRows } = await supabase
      .from("space_channel_participants")
      .select("channel_id, user_id")
      .in("channel_id", directIds);
    const otherIdByChannel = new Map<string, string>();
    for (const row of participantRows ?? []) {
      if (row.user_id !== user.id) otherIdByChannel.set(row.channel_id, row.user_id);
    }
    const profiles = await profilesById([...otherIdByChannel.values()]);
    otherByChannel = new Map(
      [...otherIdByChannel.entries()].map(([chId, otherId]) => [chId, profiles.get(otherId) ?? { id: otherId, name: null, avatar_url: null }]),
    );
  }

  return NextResponse.json({
    channels: channels.map((channel) => ({
      ...channel,
      otherParticipant: channel.kind === "direct" ? otherByChannel.get(channel.id) ?? null : null,
    })),
  });
}

export async function POST(req: Request) {
  const blocked = assertSameOriginMutation(req);
  if (blocked) return blocked;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;

  let body: unknown;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON." }, { status: 400 }); }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid chat request.", issues: parsed.error.flatten() }, { status: 400 });

  if (parsed.data.action === "create_channel") {
    const { data, error } = await supabase
      .from("space_channels")
      .insert({ created_by: user.id, business_id: parsed.data.businessId ?? null, name: parsed.data.name })
      .select("*")
      .single();
    if (error) return NextResponse.json({ error: "Could not create chat." }, { status: 500 });
    return NextResponse.json({ channel: data }, { status: 201 });
  }

  if (parsed.data.action === "start_direct_channel") {
    const limited = builderRateLimit(req);
    if (limited) return limited;
    if (parsed.data.otherUserId === user.id) return NextResponse.json({ error: "Choose a real, different Kebu person to message." }, { status: 400 });
    const { data: channelId, error } = await supabase.rpc("space_start_direct_channel", { p_other_user: parsed.data.otherUserId });
    if (error || !channelId) {
      return NextResponse.json({ error: "You can only message accepted connections." }, { status: 403 });
    }
    const { data: channel } = await supabase
      .from("space_channels")
      .select("id, created_by, business_id, kind, name, created_at, updated_at")
      .eq("id", channelId)
      .single();
    const profiles = await profilesById([parsed.data.otherUserId]);
    return NextResponse.json({
      channel: channel
        ? { ...channel, otherParticipant: profiles.get(parsed.data.otherUserId) ?? { id: parsed.data.otherUserId, name: null, avatar_url: null } }
        : null,
    }, { status: 201 });
  }

  const { data, error } = await supabase
    .from("space_messages")
    .insert({ channel_id: parsed.data.channelId, author_id: user.id, body: parsed.data.body })
    .select("*")
    .single();
  if (error) return NextResponse.json({ error: "Could not send message." }, { status: 500 });
  await supabase.from("space_channels").update({ updated_at: new Date().toISOString() }).eq("id", parsed.data.channelId);
  return NextResponse.json({ message: data }, { status: 201 });
}
