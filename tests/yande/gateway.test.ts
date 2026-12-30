import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

vi.mock("server-only", () => ({}));
const ORIGINAL_KEY = process.env.ANTHROPIC_API_KEY;
const createServiceClient = vi.hoisted(() => vi.fn());
vi.mock("@/lib/opportunity/admin", () => ({ createServiceClient }));

function messageWithText(text: string) {
  return { model: "claude-sonnet-5-5", content: [{ type: "text", text }], usage: { input_tokens: 5, output_tokens: 5 } };
}
function toolUseMessage(input: unknown) {
  return { model: "claude-sonnet-5-5", stop_reason: "tool_use", content: [{ type: "tool_use", name: "submit_result", input }], usage: { input_tokens: 5, output_tokens: 5 } };
}

function mockInsert() {
  const insert = vi.fn().mockResolvedValue({ data: null, error: null });
  createServiceClient.mockReturnValue({ from: () => ({ insert }) });
  return insert;
}

beforeEach(() => {
  vi.resetModules();
  process.env.ANTHROPIC_API_KEY = "test-key";
  createServiceClient.mockReset();
});
afterEach(() => {
  vi.restoreAllMocks();
  if (ORIGINAL_KEY === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = ORIGINAL_KEY;
});

describe("yandeChat", () => {
  it("refuses to fake a reply when Yande is not configured", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const { yandeChat } = await import("@/lib/yande/gateway");
    await expect(yandeChat({ feature: "chat_assistant", userId: null, systemPrompt: "Help.", userMessage: "Hi" }))
      .rejects.toThrow("Yande is not configured on this server yet (missing AI key).");
  });

  it("returns a real reply and records a successful interaction", async () => {
    const insert = mockInsert();
    const create = vi.fn().mockResolvedValue(messageWithText("Here is how to start."));
    vi.doMock("@anthropic-ai/sdk", () => ({ default: class { messages = { create }; } }));
    const { yandeChat } = await import("@/lib/yande/gateway");
    const history = [{ role: "user", content: "I want to open a bakery." }, { role: "assistant", content: "Let's plan the first week." }] as const;
    const result = await yandeChat({ feature: "chat_assistant", userId: "user-1", systemPrompt: "Help with Kebu.", userMessage: "How do I start?", history: [...history] });
    expect(result.reply).toBe("Here is how to start.");
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ system: expect.stringContaining("You are Yande") }));
    expect(create.mock.calls[0][0].system).toContain("Help with Kebu.");
    expect(create.mock.calls[0][0].messages).toEqual([...history, { role: "user", content: "How do I start?" }]);
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ feature: "chat_assistant", mode: "chat", outcome: "ok", user_id: "user-1" }));
    vi.doUnmock("@anthropic-ai/sdk");
  });

  it("records a failed interaction and surfaces the real error, never a fake reply", async () => {
    const insert = mockInsert();
    const create = vi.fn().mockRejectedValue(new Error("rate limited"));
    vi.doMock("@anthropic-ai/sdk", () => ({ default: class { messages = { create }; } }));
    const { yandeChat } = await import("@/lib/yande/gateway");
    await expect(yandeChat({ feature: "chat_assistant", userId: "user-1", systemPrompt: "Help.", userMessage: "Hi" })).rejects.toThrow("rate limited");
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ outcome: "error", error_message: "rate limited" }));
    vi.doUnmock("@anthropic-ai/sdk");
  });

  it("enables bounded web lookup and returns only provider-supplied HTTP(S) citations", async () => {
    const create = vi.fn().mockResolvedValue({ ...messageWithText("Current information"), stop_reason: "end_turn", content: [{ type: "text", text: "Current information", citations: [
      { type: "web_search_result_location", url: "https://example.com/source", title: "Source" },
      { type: "web_search_result_location", url: "javascript:alert(1)", title: "Invalid source" },
      { type: "web_search_result_location", url: "https://example.com/source", title: "Source" },
    ] }] });
    vi.doMock("@anthropic-ai/sdk", () => ({ default: class { messages = { create }; } }));
    const { yandeChat } = await import("@/lib/yande/gateway");
    const result = await yandeChat({ feature: "general_chat", userId: "user-1", systemPrompt: "Search when needed", userMessage: "Look this up", webSearch: true, requireComplete: true });
    expect(create.mock.calls[0][0].tools).toEqual([{ type: "web_search_20250305", name: "web_search", max_uses: 3 }]);
    expect(result).toMatchObject({ webStatus: "cited", sources: [{ url: "https://example.com/source", title: "Source" }] });
    vi.doUnmock("@anthropic-ai/sdk");
  });

  it("attaches reference images as real multimodal content blocks ahead of the text", async () => {
    mockInsert();
    const create = vi.fn().mockResolvedValue(messageWithText("Styled as requested."));
    vi.doMock("@anthropic-ai/sdk", () => ({ default: class { messages = { create }; } }));
    const { yandeChat } = await import("@/lib/yande/gateway");
    const image = { data: Buffer.from("fake-image-bytes").toString("base64"), mediaType: "image/png" as const };
    await yandeChat({ feature: "builder_website_generate", userId: "user-1", systemPrompt: "Design.", userMessage: "Make it feel like this.", images: [image] });
    const sent = create.mock.calls[0][0].messages[0];
    expect(sent.content).toEqual([
      { type: "image", source: { type: "base64", media_type: "image/png", data: image.data } },
      { type: "text", text: "Make it feel like this." },
    ]);
    vi.doUnmock("@anthropic-ai/sdk");
  });

  it("caps attached reference images at 4 and never sends a fifth", async () => {
    mockInsert();
    const create = vi.fn().mockResolvedValue(messageWithText("ok"));
    vi.doMock("@anthropic-ai/sdk", () => ({ default: class { messages = { create }; } }));
    const { yandeChat } = await import("@/lib/yande/gateway");
    const image = { data: Buffer.from("x").toString("base64"), mediaType: "image/jpeg" as const };
    await yandeChat({ feature: "builder_website_generate", userId: "user-1", systemPrompt: "Design.", userMessage: "hi", images: [image, image, image, image, image] });
    const sent = create.mock.calls[0][0].messages[0];
    expect(Array.isArray(sent.content) ? sent.content.filter((b: { type: string }) => b.type === "image").length : 0).toBe(4);
    vi.doUnmock("@anthropic-ai/sdk");
  });

  it("rejects an oversized reference image before ever calling the model", async () => {
    mockInsert();
    const create = vi.fn();
    vi.doMock("@anthropic-ai/sdk", () => ({ default: class { messages = { create }; } }));
    const { yandeChat } = await import("@/lib/yande/gateway");
    const huge = { data: Buffer.alloc(2_000_000, 1).toString("base64"), mediaType: "image/jpeg" as const };
    await expect(yandeChat({ feature: "builder_website_generate", userId: "user-1", systemPrompt: "Design.", userMessage: "hi", images: [huge] }))
      .rejects.toThrow(/too large/);
    expect(create).not.toHaveBeenCalled();
    vi.doUnmock("@anthropic-ai/sdk");
  });

  it("sends plain text (no content-block array) when no images are attached — zero behavior change for every existing caller", async () => {
    mockInsert();
    const create = vi.fn().mockResolvedValue(messageWithText("ok"));
    vi.doMock("@anthropic-ai/sdk", () => ({ default: class { messages = { create }; } }));
    const { yandeChat } = await import("@/lib/yande/gateway");
    await yandeChat({ feature: "chat_assistant", userId: "user-1", systemPrompt: "Help.", userMessage: "Hi" });
    expect(create.mock.calls[0][0].messages[0].content).toBe("Hi");
    vi.doUnmock("@anthropic-ai/sdk");
  });

  it("never lets a logging failure break the real response", async () => {
    createServiceClient.mockImplementation(() => { throw new Error("db down"); });
    const create = vi.fn().mockResolvedValue(messageWithText("Still works."));
    vi.doMock("@anthropic-ai/sdk", () => ({ default: class { messages = { create }; } }));
    const { yandeChat } = await import("@/lib/yande/gateway");
    const result = await yandeChat({ feature: "chat_assistant", userId: "user-1", systemPrompt: "Help.", userMessage: "Hi" });
    expect(result.reply).toBe("Still works.");
    vi.doUnmock("@anthropic-ai/sdk");
  });
});

describe("yandeStructured", () => {
  const schema = z.object({ summary: z.string() });

  it("forces tool-use and returns schema-validated output", async () => {
    mockInsert();
    const create = vi.fn().mockResolvedValue(toolUseMessage({ summary: "A real result." }));
    vi.doMock("@anthropic-ai/sdk", () => ({ default: class { messages = { create }; } }));
    const { yandeStructured } = await import("@/lib/yande/gateway");
    const result = await yandeStructured({ feature: "liguey_applicant_insight", userId: "user-1", systemPrompt: "Review.", schema, data: { a: 1 } });
    expect(result.output).toEqual({ summary: "A real result." });
    expect(create.mock.calls[0][0].tool_choice).toEqual({ type: "tool", name: "submit_result" });
    vi.doUnmock("@anthropic-ai/sdk");
  });

  it("fails closed when the model does not use the tool", async () => {
    mockInsert();
    const create = vi.fn().mockResolvedValue({ model: "claude-sonnet-5-5", stop_reason: "end_turn", content: [{ type: "text", text: "no" }], usage: { input_tokens: 1, output_tokens: 1 } });
    vi.doMock("@anthropic-ai/sdk", () => ({ default: class { messages = { create }; } }));
    const { yandeStructured } = await import("@/lib/yande/gateway");
    await expect(yandeStructured({ feature: "liguey_applicant_insight", userId: null, systemPrompt: "Review.", schema, data: {} })).rejects.toThrow("did not complete a structured result");
    vi.doUnmock("@anthropic-ai/sdk");
  });

  it("fails closed when the tool input does not match the schema, without fabricating a fallback", async () => {
    mockInsert();
    const create = vi.fn().mockResolvedValue(toolUseMessage({ wrongField: 1 }));
    vi.doMock("@anthropic-ai/sdk", () => ({ default: class { messages = { create }; } }));
    const { yandeStructured } = await import("@/lib/yande/gateway");
    await expect(yandeStructured({ feature: "liguey_applicant_insight", userId: null, systemPrompt: "Review.", schema, data: {} })).rejects.toThrow();
    vi.doUnmock("@anthropic-ai/sdk");
  });

  it("rejects an oversized input before ever calling the model", async () => {
    mockInsert();
    const create = vi.fn();
    vi.doMock("@anthropic-ai/sdk", () => ({ default: class { messages = { create }; } }));
    const { yandeStructured } = await import("@/lib/yande/gateway");
    const huge = { blob: "x".repeat(70_000) };
    await expect(yandeStructured({ feature: "liguey_applicant_insight", userId: null, systemPrompt: "Review.", schema, data: huge })).rejects.toThrow(/too large/);
    expect(create).not.toHaveBeenCalled();
    vi.doUnmock("@anthropic-ai/sdk");
  });

  it("attaches a real reference image as a multimodal content block ahead of the DATA text block", async () => {
    mockInsert();
    const create = vi.fn().mockResolvedValue(toolUseMessage({ summary: "Styled proposal." }));
    vi.doMock("@anthropic-ai/sdk", () => ({ default: class { messages = { create }; } }));
    const { yandeStructured } = await import("@/lib/yande/gateway");
    const image = { data: Buffer.from("fake-reference").toString("base64"), mediaType: "image/png" as const };
    await yandeStructured({ feature: "kebu_code", userId: "user-1", systemPrompt: "Propose.", schema, data: { a: 1 }, images: [image] });
    const sent = create.mock.calls[0][0].messages[0].content;
    expect(sent[0]).toMatchObject({ type: "image", source: { type: "base64", media_type: "image/png", data: image.data } });
    expect(sent.at(-1)).toMatchObject({ type: "text", text: expect.stringContaining("DATA") });
    vi.doUnmock("@anthropic-ai/sdk");
  });

  it("sends the plain DATA string (no content-block array) when no images are attached", async () => {
    mockInsert();
    const create = vi.fn().mockResolvedValue(toolUseMessage({ summary: "ok" }));
    vi.doMock("@anthropic-ai/sdk", () => ({ default: class { messages = { create }; } }));
    const { yandeStructured } = await import("@/lib/yande/gateway");
    await yandeStructured({ feature: "liguey_applicant_insight", userId: "user-1", systemPrompt: "Review.", schema, data: { a: 1 } });
    expect(create.mock.calls[0][0].messages[0].content).toContain("DATA");
    vi.doUnmock("@anthropic-ai/sdk");
  });

  it("an undeclared missing capability (e.g. image_generation) fails honestly before ever reaching the provider — queue item #13's routing, never a silent text fallback", async () => {
    const create = vi.fn();
    vi.doMock("@anthropic-ai/sdk", () => ({ default: class { messages = { create }; } }));
    const { yandeStructured } = await import("@/lib/yande/gateway");
    await expect(
      yandeStructured({ feature: "liguey_applicant_insight", userId: null, systemPrompt: "Review.", schema, data: {}, capability: "image_generation" }),
    ).rejects.toThrow(/no provider/i);
    expect(create).not.toHaveBeenCalled();
    vi.doUnmock("@anthropic-ai/sdk");
  });
});
