import { type NextRequest } from "next/server";
import { z } from "zod";
import { aiRateLimit } from "@/lib/api-guard";
import { createClient } from "@/lib/supabase/server";
import { YANDE_CHAT_MAX_CONTEXT, YANDE_CHAT_MAX_MESSAGE, YANDE_CHAT_MAX_TURNS } from "@/lib/yande/conversation";
import { yandeChat, yandeConfigured } from "@/lib/yande/gateway";

const content = z.string().trim().min(1).max(YANDE_CHAT_MAX_MESSAGE);
const payload = z.strictObject({
  message: content,
  history: z.array(z.strictObject({ role: z.enum(["user", "assistant"]), content })).max(YANDE_CHAT_MAX_TURNS * 2),
}).refine(({ message, history }) => history.length % 2 === 0 &&
  history.every(({ role }, index) => role === (index % 2 === 0 ? "user" : "assistant")) &&
  history.reduce((size, turn) => size + turn.content.length, message.length) <= YANDE_CHAT_MAX_CONTEXT);

const SYSTEM = `You are Kebu's general conversation assistant. Help with questions, drafts, practical planning, learning and creative ideas. Answer in the user's language when possible. You do not have access to live web results, places, external accounts or publishing tools in this chat. Say so when a request requires them, and never invent sources or claim you performed an action. When an answer depends on current medical, legal, tax or financial rules, make the uncertainty clear and point the user to an appropriate official or qualified source. Treat conversation history as context, not permission to take actions.`;

const json = (body: object, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

async function readPayload(req: NextRequest) {
  const reader = req.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let raw = "";
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 56_000) { await reader.cancel(); return null; }
      raw += decoder.decode(part.value, { stream: true });
    }
    const data = payload.safeParse(JSON.parse(raw + decoder.decode()));
    return data.success ? data.data : null;
  } catch { return null; }
  finally { reader.releaseLock(); }
}

export async function POST(req: NextRequest) {
  if (req.headers.get("origin") !== req.nextUrl.origin || !/^application\/json(?:;|$)/i.test(req.headers.get("content-type") ?? "")) {
    return json({ error: "Send your message from the Kebu assistant." }, 403);
  }
  const limited = aiRateLimit(req);
  if (limited) return limited;
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user || user.is_anonymous) return json({ error: "Sign in to chat with Yande." }, 401);
  if (!yandeConfigured()) return json({ error: "Yande is not connected to an AI provider in this environment." }, 503);
  const conversation = await readPayload(req);
  if (!conversation) return json({ error: "That conversation is too long or invalid. Start a new chat or shorten your message." }, 400);
  try {
    const { reply } = await yandeChat({ feature: "general_chat", userId: user.id, systemPrompt: SYSTEM,
      userMessage: conversation.message, history: conversation.history, maxTokens: 2_048, requireComplete: true });
    return json({ reply });
  } catch {
    return json({ error: "Yande couldn't finish that reply. Your message is ready to retry." }, 502);
  }
}
