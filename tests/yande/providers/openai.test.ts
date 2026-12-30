import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

/**
 * Mocked-contract tests for lib/yande/providers/openai.ts — MOCKED-CONTRACT-TESTED, never
 * LIVE-VERIFIED. Every test here mocks the global `fetch`; none of them ever reach
 * api.openai.com. They prove: (a) the adapter sends the request shape documented at
 * developers.openai.com (see openai.ts's own citations), and (b) the adapter correctly parses a
 * response shaped the way those docs describe. They cannot prove the real API actually behaves
 * this way — only a genuine authenticated call can, and none has been made (no OPENAI_API_KEY
 * exists in this environment).
 */

const ORIGINAL_ENV = { ...process.env };

function mockFetchOnce(status: number, body: unknown) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  process.env = { ...ORIGINAL_ENV, OPENAI_API_KEY: "sk-test-mock-key-not-real" };
});

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("openAiConfigured", () => {
  it("is false when OPENAI_API_KEY is unset — the real state of this environment today", async () => {
    process.env = { ...ORIGINAL_ENV };
    delete process.env.OPENAI_API_KEY;
    const { openAiConfigured } = await import("@/lib/yande/providers/openai");
    expect(openAiConfigured()).toBe(false);
  });

  it("is true once a key is present", async () => {
    const { openAiConfigured } = await import("@/lib/yande/providers/openai");
    expect(openAiConfigured()).toBe(true);
  });
});

describe("openAiProvider.chat", () => {
  it("throws honestly, before ever calling fetch, when not configured", async () => {
    process.env = { ...ORIGINAL_ENV };
    delete process.env.OPENAI_API_KEY;
    const fetchMock = mockFetchOnce(200, {});
    const { openAiProvider } = await import("@/lib/yande/providers/openai");
    await expect(
      openAiProvider.chat({ model: "gpt-6.2-sol", system: "sys", history: [], userMessage: "hi", maxTokens: 100, timeoutMs: 1000 }),
    ).rejects.toThrow(/not configured/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the documented Responses API request shape: model, instructions, input, max_output_tokens", async () => {
    const fetchMock = mockFetchOnce(200, {
      id: "resp_1",
      model: "gpt-6.2-sol",
      status: "completed",
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "hello back" }] }],
      usage: { input_tokens: 10, output_tokens: 4 },
    });
    const { openAiProvider } = await import("@/lib/yande/providers/openai");
    const result = await openAiProvider.chat({
      model: "gpt-6.2-sol",
      system: "You are a test.",
      history: [{ role: "user", content: "previous turn" }],
      userMessage: "hi",
      maxTokens: 256,
      timeoutMs: 5000,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer sk-test-mock-key-not-real");
    const body = JSON.parse(init.body);
    expect(body.model).toBe("gpt-6.2-sol");
    expect(body.instructions).toBe("You are a test.");
    expect(body.max_output_tokens).toBe(256);
    expect(body.input).toEqual([{ role: "user", content: "previous turn" }, { role: "user", content: "hi" }]);

    expect(result).toEqual({
      model: "gpt-6.2-sol",
      text: "hello back",
      finishedCleanly: true,
      usage: { inputTokens: 10, outputTokens: 4 },
    });
  });

  it("builds the documented multimodal input_image shape when images are attached", async () => {
    const fetchMock = mockFetchOnce(200, {
      id: "resp_2",
      model: "gpt-6.3-astra",
      status: "completed",
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "I see it" }] }],
      usage: { input_tokens: 50, output_tokens: 6 },
    });
    const { openAiProvider } = await import("@/lib/yande/providers/openai");
    await openAiProvider.chat({
      model: "gpt-6.3-astra",
      system: "sys",
      history: [],
      userMessage: "what is this?",
      images: [{ data: "QUJD", mediaType: "image/png" }],
      maxTokens: 100,
      timeoutMs: 5000,
    });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.input).toEqual([
      {
        role: "user",
        content: [
          { type: "input_image", image_url: "data:image/png;base64,QUJD" },
          { type: "input_text", text: "what is this?" },
        ],
      },
    ]);
  });

  it("maps adaptive thinking to reasoning.effort = medium, and a fixed budget to high, never inventing a new neutral enum value", async () => {
    const fetchMock = mockFetchOnce(200, {
      id: "r",
      model: "gpt-6.3-astra",
      status: "completed",
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "ok" }] }],
      usage: { input_tokens: 1, output_tokens: 1 },
    });
    const { openAiProvider } = await import("@/lib/yande/providers/openai");
    await openAiProvider.chat({ model: "gpt-6.3-astra", system: "s", history: [], userMessage: "x", maxTokens: 10, timeoutMs: 1000, thinking: { mode: "adaptive" } });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).reasoning).toEqual({ effort: "medium" });

    await openAiProvider.chat({ model: "gpt-6.3-astra", system: "s", history: [], userMessage: "x", maxTokens: 10, timeoutMs: 1000, thinking: { mode: "enabled", budgetTokens: 4000 } });
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).reasoning).toEqual({ effort: "high" });
  });

  it("reports finishedCleanly: false for an incomplete status, never silently treating a truncated reply as finished", async () => {
    mockFetchOnce(200, {
      id: "r",
      model: "gpt-6.2-sol",
      status: "incomplete",
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "cut off" }] }],
      usage: { input_tokens: 1, output_tokens: 1 },
    });
    const { openAiProvider } = await import("@/lib/yande/providers/openai");
    const result = await openAiProvider.chat({ model: "gpt-6.2-sol", system: "s", history: [], userMessage: "x", maxTokens: 10, timeoutMs: 1000 });
    expect(result.finishedCleanly).toBe(false);
  });

  it("extracts https(s)-only url_citation annotations when webSearch is requested, dropping malformed/credentialed URLs exactly as the Anthropic adapter does", async () => {
    mockFetchOnce(200, {
      id: "r",
      model: "gpt-6.3-astra",
      status: "completed",
      output: [
        { type: "web_search_call", id: "w1", status: "completed" },
        {
          type: "message",
          role: "assistant",
          content: [
            {
              type: "output_text",
              text: "cited reply",
              annotations: [
                { type: "url_citation", url: "https://example.com/page", title: "Example" },
                { type: "url_citation", url: "javascript:alert(1)", title: "bad" },
                { type: "url_citation", url: "https://user:pass@example.com/creds", title: "creds" },
              ],
            },
          ],
        },
      ],
      usage: { input_tokens: 1, output_tokens: 1 },
    });
    const { openAiProvider } = await import("@/lib/yande/providers/openai");
    const result = await openAiProvider.chat({ model: "gpt-6.3-astra", system: "s", history: [], userMessage: "x", maxTokens: 10, timeoutMs: 1000, webSearch: true });
    expect(result.citations).toEqual([{ url: "https://example.com/page", title: "Example" }]);
    expect(result.webSearchFailed).toBe(false);
  });

  it("reports webSearchFailed when a web_search_call happened but produced no usable citations", async () => {
    mockFetchOnce(200, {
      id: "r",
      model: "gpt-6.3-astra",
      status: "completed",
      output: [
        { type: "web_search_call", id: "w1", status: "completed" },
        { type: "message", role: "assistant", content: [{ type: "output_text", text: "no sources found" }] },
      ],
      usage: { input_tokens: 1, output_tokens: 1 },
    });
    const { openAiProvider } = await import("@/lib/yande/providers/openai");
    const result = await openAiProvider.chat({ model: "gpt-6.3-astra", system: "s", history: [], userMessage: "x", maxTokens: 10, timeoutMs: 1000, webSearch: true });
    expect(result.webSearchFailed).toBe(true);
    expect(result.citations).toEqual([]);
  });

  it("surfaces a clear error on a non-OK HTTP response, including the status code", async () => {
    mockFetchOnce(401, { error: { message: "Incorrect API key provided." } });
    const { openAiProvider } = await import("@/lib/yande/providers/openai");
    await expect(openAiProvider.chat({ model: "gpt-6.2-sol", system: "s", history: [], userMessage: "x", maxTokens: 10, timeoutMs: 1000 })).rejects.toThrow(/401/);
  });
});

describe("openAiProvider.structured", () => {
  it("forces a single named function tool call, matching the Anthropic adapter's tool_choice pattern", async () => {
    const fetchMock = mockFetchOnce(200, {
      id: "r",
      model: "gpt-6.3-astra",
      status: "completed",
      output: [{ type: "function_call", call_id: "call_1", name: "submit_result", arguments: JSON.stringify({ ok: true, count: 3 }) }],
      usage: { input_tokens: 20, output_tokens: 8 },
    });
    const { openAiProvider } = await import("@/lib/yande/providers/openai");
    const result = await openAiProvider.structured({
      model: "gpt-6.3-astra",
      system: "s",
      data: { a: 1 },
      jsonSchema: { type: "object", properties: { ok: { type: "boolean" }, count: { type: "number" } } },
      toolName: "submit_result",
      maxTokens: 500,
    });

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.tools).toEqual([
      { type: "function", name: "submit_result", description: "Return the result without executing any change.", parameters: { type: "object", properties: { ok: { type: "boolean" }, count: { type: "number" } } }, strict: true },
    ]);
    expect(body.tool_choice).toEqual({ type: "function", name: "submit_result" });
    expect(result).toEqual({ model: "gpt-6.3-astra", rawOutput: { ok: true, count: 3 }, usage: { inputTokens: 20, outputTokens: 8 } });
  });

  it("throws YandeProviderError carrying real usage when the response status isn't completed — mirrors the real-tokens-already-spent regression the Anthropic adapter fixed", async () => {
    mockFetchOnce(200, {
      id: "r",
      model: "gpt-6.3-astra",
      status: "incomplete",
      output: [],
      usage: { input_tokens: 15, output_tokens: 2 },
    });
    const { openAiProvider } = await import("@/lib/yande/providers/openai");
    const { YandeProviderError } = await import("@/lib/yande/providers/types");
    await expect(
      openAiProvider.structured({ model: "gpt-6.3-astra", system: "s", data: {}, jsonSchema: {}, toolName: "submit_result", maxTokens: 10 }),
    ).rejects.toMatchObject({ usage: { inputTokens: 15, outputTokens: 2 } });
    try {
      await openAiProvider.structured({ model: "gpt-6.3-astra", system: "s", data: {}, jsonSchema: {}, toolName: "submit_result", maxTokens: 10 });
    } catch (e) {
      expect(e).toBeInstanceOf(YandeProviderError);
    }
  });

  it("throws YandeProviderError when the wrong tool (or more than one) was called, still carrying real usage", async () => {
    mockFetchOnce(200, {
      id: "r",
      model: "gpt-6.3-astra",
      status: "completed",
      output: [{ type: "function_call", call_id: "c1", name: "some_other_tool", arguments: "{}" }],
      usage: { input_tokens: 9, output_tokens: 3 },
    });
    const { openAiProvider } = await import("@/lib/yande/providers/openai");
    await expect(
      openAiProvider.structured({ model: "gpt-6.3-astra", system: "s", data: {}, jsonSchema: {}, toolName: "submit_result", maxTokens: 10 }),
    ).rejects.toMatchObject({ usage: { inputTokens: 9, outputTokens: 3 }, message: expect.stringMatching(/incompatible/i) });
  });

  it("throws YandeProviderError on unparseable JSON arguments, rather than letting JSON.parse's raw error escape uncaught", async () => {
    mockFetchOnce(200, {
      id: "r",
      model: "gpt-6.3-astra",
      status: "completed",
      output: [{ type: "function_call", call_id: "c1", name: "submit_result", arguments: "{not valid json" }],
      usage: { input_tokens: 5, output_tokens: 1 },
    });
    const { openAiProvider } = await import("@/lib/yande/providers/openai");
    await expect(
      openAiProvider.structured({ model: "gpt-6.3-astra", system: "s", data: {}, jsonSchema: {}, toolName: "submit_result", maxTokens: 10 }),
    ).rejects.toThrow(/not valid json/i);
  });
});

describe("cancelOpenAiResponse", () => {
  it("calls the documented cancel endpoint with the response id in the path", async () => {
    const fetchMock = mockFetchOnce(200, { id: "resp_123", status: "cancelled" });
    const { cancelOpenAiResponse } = await import("@/lib/yande/providers/openai");
    const result = await cancelOpenAiResponse("resp_123");
    expect(fetchMock).toHaveBeenCalledWith("https://api.openai.com/v1/responses/resp_123/cancel", expect.objectContaining({ method: "POST" }));
    expect(result).toEqual({ id: "resp_123", status: "cancelled" });
  });

  it("URL-encodes the response id", async () => {
    const fetchMock = mockFetchOnce(200, { id: "resp/weird id", status: "cancelled" });
    const { cancelOpenAiResponse } = await import("@/lib/yande/providers/openai");
    await cancelOpenAiResponse("resp/weird id");
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.openai.com/v1/responses/resp%2Fweird%20id/cancel");
  });

  it("throws honestly when not configured", async () => {
    process.env = { ...ORIGINAL_ENV };
    delete process.env.OPENAI_API_KEY;
    const { cancelOpenAiResponse } = await import("@/lib/yande/providers/openai");
    await expect(cancelOpenAiResponse("resp_123")).rejects.toThrow(/not configured/i);
  });
});

describe("openAiChatStream", () => {
  function sseStream(lines: string[]): ReadableStream<Uint8Array> {
    const encoder = new TextEncoder();
    return new ReadableStream({
      start(controller) {
        for (const line of lines) controller.enqueue(encoder.encode(line));
        controller.close();
      },
    });
  }

  it("yields delta events then a done event with real usage, parsing the documented SSE event shape", async () => {
    const body = sseStream([
      `data: ${JSON.stringify({ type: "response.output_text.delta", delta: "Hello" })}\n\n`,
      `data: ${JSON.stringify({ type: "response.output_text.delta", delta: " world" })}\n\n`,
      `data: ${JSON.stringify({ type: "response.completed", response: { id: "r", model: "gpt-6.3-astra", status: "completed", output: [], usage: { input_tokens: 7, output_tokens: 2 } } })}\n\n`,
      `data: [DONE]\n\n`,
    ]);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, status: 200, body, text: async () => "" }),
    );
    const { openAiChatStream } = await import("@/lib/yande/providers/openai");
    const events: unknown[] = [];
    for await (const event of openAiChatStream({ model: "gpt-6.3-astra", system: "s", history: [], userMessage: "hi", maxTokens: 50, timeoutMs: 1000 })) {
      events.push(event);
    }
    expect(events).toEqual([
      { type: "delta", text: "Hello" },
      { type: "delta", text: " world" },
      { type: "done", usage: { inputTokens: 7, outputTokens: 2 } },
    ]);
  });

  it("throws on a stream error event rather than silently ending the stream", async () => {
    const body = sseStream([`data: ${JSON.stringify({ type: "error", message: "boom" })}\n\n`]);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200, body, text: async () => "" }));
    const { openAiChatStream } = await import("@/lib/yande/providers/openai");
    await expect(async () => {
      const iterator = openAiChatStream({ model: "gpt-6.3-astra", system: "s", history: [], userMessage: "hi", maxTokens: 50, timeoutMs: 1000 });
      for await (const event of iterator) {
        void event; // drain
      }
    }).rejects.toThrow(/stream error/i);
  });
});

describe("buildMcpTool", () => {
  it("builds the documented mcp tool shape with server_url and require_approval", async () => {
    const { buildMcpTool } = await import("@/lib/yande/providers/openai");
    expect(buildMcpTool({ serverUrl: "https://mcp.example.com" })).toEqual({ type: "mcp", server_url: "https://mcp.example.com", require_approval: "always" });
    expect(buildMcpTool({ serverUrl: "https://mcp.example.com", requireApproval: "never" })).toEqual({ type: "mcp", server_url: "https://mcp.example.com", require_approval: "never" });
  });
});
