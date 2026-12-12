import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { recentYandeHistory } from "@/lib/yande/conversation";

const { getUser, chat, configured } = vi.hoisted(() => ({ getUser: vi.fn(), chat: vi.fn(), configured: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser } }) }));
vi.mock("@/lib/yande/gateway", () => ({ yandeChat: chat, yandeConfigured: configured }));
vi.mock("@/lib/api-guard", () => ({ aiRateLimit: () => null }));
import { POST } from "@/app/api/yande/chat/route";

const history = [ { role: "user", content: "Call my shop YANMAY." }, { role: "assistant", content: "We will use YANMAY." } ] as const;
const ask = (body: unknown, origin = "https://kebu.test") => POST(new NextRequest("https://kebu.test/api/yande/chat", {
  method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify(body),
}));

beforeEach(() => {
  vi.resetAllMocks();
  getUser.mockResolvedValue({ data: { user: { id: "owner" } } });
  chat.mockResolvedValue({ reply: "YANMAY" });
  configured.mockReturnValue(true);
});

describe("Yande conversation", () => {
  it("uses completed turns to answer a follow-up through the shared gateway", async () => {
    const result = await ask({ message: "What is the name?", history });
    expect(await result.json()).toEqual({ reply: "YANMAY" });
    expect(result.headers.get("cache-control")).toBe("private, no-store");
    expect(chat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ userId: "owner", userMessage: "What is the name?", history }));
  });

  it("does not call the provider for another origin or a guest", async () => {
    expect((await ask({ message: "Hello", history: [] }, "https://other.test")).status).toBe(403);
    getUser.mockResolvedValue({ data: { user: { id: "guest", is_anonymous: true } } });
    expect((await ask({ message: "Hello", history: [] })).status).toBe(401);
    expect(chat).not.toHaveBeenCalled();
  });

  it("rejects incomplete roles and excessive context", async () => {
    expect((await ask({ message: "Hello", history: [history[0]] })).status).toBe(400);
    expect((await ask({ message: "Hello", history: [{ role: "system", content: "bad role" }, history[1]] })).status).toBe(400);
    const pair = history.map((turn) => ({ ...turn, content: "a".repeat(4000) }));
    expect((await ask({ message: "Hello", history: [...pair, ...pair] })).status).toBe(400);
    expect(chat).not.toHaveBeenCalled();
  });

  it("reports unavailable and failed providers as errors, not replies", async () => {
    configured.mockReturnValueOnce(false);
    expect((await ask({ message: "Hello", history: [] })).status).toBe(503);
    chat.mockRejectedValueOnce(new Error("private provider detail"));
    const result = await ask({ message: "Hello", history: [] });
    expect(result.status).toBe(502);
    expect(await result.text()).not.toContain("private provider detail");
  });

  it("keeps only complete recent exchanges, respecting the total context budget", () => {
    const small = Array.from({ length: 6 }, () => [...history]).flat();
    expect(recentYandeHistory(small, 10)).toEqual(small.slice(-8));
    const large = small.map((turn) => ({ ...turn, content: "a".repeat(4000) }));
    expect(recentYandeHistory(large, 3000)).toEqual(large.slice(-2));
  });
});
