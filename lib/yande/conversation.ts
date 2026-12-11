export const YANDE_CHAT_MAX_MESSAGE = 4_000;
export const YANDE_CHAT_MAX_TURNS = 4;
export const YANDE_CHAT_MAX_CONTEXT = 12_000;

export type YandeMessage = { role: "user" | "assistant"; content: string };

/** Keep the newest contiguous, complete exchanges within the request budget. */
export function recentYandeHistory(messages: YandeMessage[], nextLength: number) {
  const history: YandeMessage[] = [];
  let length = nextLength;
  for (let index = messages.length - 2; index >= 0 && history.length < YANDE_CHAT_MAX_TURNS * 2; index -= 2) {
    const [user, assistant] = messages.slice(index, index + 2);
    if (user.role !== "user" || assistant.role !== "assistant") break;
    const answer = { role: assistant.role, content: assistant.content.slice(0, YANDE_CHAT_MAX_MESSAGE) };
    length += user.content.length + answer.content.length;
    if (length > YANDE_CHAT_MAX_CONTEXT) break;
    history.unshift(user, answer);
  }
  return history;
}
