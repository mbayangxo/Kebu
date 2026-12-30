import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { YandeCapability } from "@/lib/yande/capabilities";
import {
  YandeProviderError,
  type YandeProvider,
  type YandeProviderChatRequest,
  type YandeProviderChatResponse,
  type YandeProviderCitation,
  type YandeProviderStructuredRequest,
  type YandeProviderStructuredResponse,
} from "@/lib/yande/providers/types";

const MAX_STRUCTURED_OUTPUT_BYTES = 65_536;

function client(timeoutMs: number) {
  return new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
    timeout: timeoutMs,
    maxRetries: 0,
    ...(process.env.ANTHROPIC_BASE_URL ? { baseURL: process.env.ANTHROPIC_BASE_URL } : {}),
  });
}

function buildMessages(req: YandeProviderChatRequest): Anthropic.MessageParam[] {
  const userContent: Anthropic.MessageParam["content"] = req.images?.length
    ? [
        ...req.images.map((image) => ({ type: "image" as const, source: { type: "base64" as const, media_type: image.mediaType, data: image.data } })),
        { type: "text" as const, text: req.userMessage },
      ]
    : req.userMessage;
  return [...req.history, { role: "user", content: userContent }];
}

/** Extracts and validates web-search citations from an Anthropic response, exactly the real
 * checks the shared gateway always ran: https(s)-only, no embedded credentials, malformed
 * provider URLs dropped silently rather than shown broken. Does not deduplicate — the caller
 * (the gateway) owns the final de-dup/cap policy, which is cross-provider, not Anthropic-specific. */
function extractCitations(content: Anthropic.ContentBlock[]): { citations: YandeProviderCitation[]; webSearchFailed: boolean } {
  const citations: YandeProviderCitation[] = [];
  let webSearchFailed = false;
  for (const block of content) {
    if (block.type === "web_search_tool_result" && !Array.isArray(block.content)) webSearchFailed = true;
    if (block.type !== "text") continue;
    for (const citation of block.citations ?? []) {
      if (citation.type !== "web_search_result_location") continue;
      try {
        const url = new URL(citation.url);
        if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) continue;
        citations.push({ url: url.href, title: citation.title?.slice(0, 240) || url.hostname });
      } catch {
        /* Do not surface a malformed provider URL. */
      }
    }
  }
  return { citations, webSearchFailed };
}

export const anthropicProvider: YandeProvider = {
  id: "anthropic",
  capabilities: ["reasoning", "coding", "visual_understanding"] satisfies readonly YandeCapability[],

  async chat(req: YandeProviderChatRequest): Promise<YandeProviderChatResponse> {
    const anthropic = client(req.timeoutMs);
    const messages = buildMessages(req);
    // No second (request-options) argument here — yandeChat has never accepted an abort
    // signal, unlike yandeStructured below. Matches the pre-refactor call exactly (a test
    // asserts the full single-argument call shape).
    const response = await anthropic.messages.create({
      model: req.model,
      max_tokens: req.maxTokens,
      ...(req.thinking
        ? { thinking: req.thinking.mode === "adaptive" ? { type: "adaptive" as const } : { type: "enabled" as const, budget_tokens: req.thinking.budgetTokens } }
        : {}),
      system: req.system,
      messages,
      ...(req.webSearch ? { tools: [{ type: "web_search_20250305" as const, name: "web_search" as const, max_uses: 3 }] } : {}),
    });
    const text = response.content
      .filter((block) => block.type === "text")
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("\n")
      .trim();
    const { citations, webSearchFailed } = req.webSearch ? extractCitations(response.content) : { citations: undefined, webSearchFailed: undefined };
    return {
      model: response.model,
      text,
      finishedCleanly: response.stop_reason === "end_turn",
      usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens },
      ...(req.webSearch ? { citations, webSearchFailed } : {}),
    };
  },

  async structured(req: YandeProviderStructuredRequest): Promise<YandeProviderStructuredResponse> {
    const anthropic = client(45_000);
    const response = await anthropic.messages.create(
      {
        model: req.model,
        max_tokens: req.maxTokens,
        system: req.system,
        messages: [{ role: "user", content: req.images?.length ? [
          ...req.images.map(image => ({ type: "image" as const, source: { type: "base64" as const, media_type: image.mediaType, data: image.data } })),
          { type: "text", text: `DATA\n${JSON.stringify(req.data)}` },
        ] : `DATA\n${JSON.stringify(req.data)}` }],
        tools: [
          {
            name: req.toolName,
            description: "Return the result without executing any change.",
            input_schema: req.jsonSchema as Anthropic.Tool.InputSchema,
          },
        ],
        tool_choice: { type: "tool", name: req.toolName },
      },
      { signal: req.signal },
    );
    // Real tokens were already spent by this point regardless of what validation below finds —
    // captured once here so either a YandeProviderError below or the real return carries it.
    const usage = { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens };
    if (response.stop_reason !== "tool_use") throw new YandeProviderError("Yande did not complete a structured result.", usage);
    const blocks = response.content.filter((block) => block.type === "tool_use");
    if (
      blocks.length !== 1 ||
      blocks[0].name !== req.toolName ||
      new TextEncoder().encode(JSON.stringify(blocks[0].input)).length > MAX_STRUCTURED_OUTPUT_BYTES
    ) {
      throw new YandeProviderError("Yande's response was incompatible.", usage);
    }
    return { model: response.model, rawOutput: blocks[0].input, usage };
  },
};
