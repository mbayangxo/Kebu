import "server-only";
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

/**
 * OpenAI provider adapter (queue — OpenAI provider integration prep, December 2026). Implements
 * the same provider-neutral `YandeProvider` interface lib/yande/providers/anthropic.ts does,
 * against OpenAI's Responses API, per OpenAI's own current documentation at developers.openai.com
 * (see lib/yande/providers/openai-capabilities.ts for the per-model capability table and its
 * sources — every request shape below matches what those pages document, not an older model
 * family's docs and not a guess).
 *
 * STATUS — read before touching this file or trusting anything it returns:
 * - DOCUMENTED: the request/response shapes below (fields, tool types, reasoning.effort values,
 *   structured-output-via-forced-function-call, usage field names) are transcribed from OpenAI's
 *   own docs, cited inline.
 * - MOCKED-CONTRACT-TESTED: tests/yande/providers/openai.test.ts proves this file builds the
 *   documented request shape and correctly parses the documented response shape, against a
 *   mocked `fetch` — it has NEVER made a real HTTP call to api.openai.com.
 * - NOT LIVE-VERIFIED: no OPENAI_API_KEY exists in this environment (confirmed via `env | grep
 *   -i OPENAI` returning nothing). Nothing in this file has executed against the real OpenAI API.
 * - NOT OPERATIONAL: this module is deliberately NOT added to lib/yande/router.ts's
 *   REGISTERED_PROVIDERS, and lib/yande/capabilities.ts's status table still honestly reports
 *   every OpenAI-servable capability as "missing" for Yandé as a whole. Registering this provider
 *   and flipping any capability to "functional" must wait until a real OPENAI_API_KEY is
 *   configured (see docs/KEBU_OPENAI_CREDENTIAL_SETUP.md) and at least one real, non-mocked,
 *   successful call has been made and reviewed — i.e. genuine live execution, never "it compiles
 *   and the mocked tests pass".
 *
 * OUTPUT SHAPE, deliberately unopinionated: this adapter carries OpenAI's response through as
 * plain text / raw tool-call JSON (YandeProviderChatResponse.text, StructuredResponse.rawOutput)
 * — exactly as lib/yande/providers/anthropic.ts does for Claude. It does NOT attempt to convert a
 * code-shaped Astra output into a Kebu WebsiteDefinition/KCD document at this layer. Per
 * docs/KEBU_ASTRA_AND_CREATIVE_TECH_RESEARCH_2026-12-29.md, every verified real Astra creative
 * demonstration produces source code (Remotion/React components, a Blender script, a game diff),
 * not a structured design-document object — so "how does generated code become an editable Kebu
 * project" is a real, separate architecture problem for whoever does the actual creative
 * integration, not something this provider-prep layer should solve or fake.
 *
 * Uses plain `fetch` against the Responses API rather than adding the `openai` npm package as a
 * new dependency during prep-only work with no credential to exercise it against — the adapter
 * surface is small enough (one endpoint, one cancel endpoint) that a raw HTTP client is not a
 * real burden, and it keeps this prep branch's dependency footprint at zero. Revisit once live
 * execution is authorized, if the official SDK's retry/streaming ergonomics are wanted.
 */

const MAX_STRUCTURED_OUTPUT_BYTES = 65_536;

export function openAiConfigured(): boolean {
  return Boolean(process.env.OPENAI_API_KEY?.trim());
}

function baseUrl(): string {
  return process.env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1";
}

function headers(): Record<string, string> {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
  };
}

/** developers.openai.com/api/docs/api-reference/responses — `reasoning.effort` accepts
 * none/minimal/low/medium/high/xhigh/max depending on model; the neutral YandeProviderThinkingConfig
 * only distinguishes "adaptive" vs a fixed token budget (Anthropic's shape), so this maps that
 * onto the closest documented OpenAI effort level rather than inventing a new neutral enum member
 * just for one provider — "adaptive" maps to "medium" (OpenAI's own documented default), and a
 * fixed budget maps to the highest bounded effort ("high") since OpenAI's reasoning.effort is a
 * qualitative level, not a token count, and there is no lossless translation of a token budget
 * into one of OpenAI's seven levels. */
function toReasoningEffort(thinking: YandeProviderChatRequest["thinking"]): string | undefined {
  if (!thinking) return undefined;
  if (thinking.mode === "adaptive") return "medium";
  return "high";
}

type OpenAiResponsesInputItem =
  | { role: "user" | "assistant"; content: string }
  | { role: "user"; content: Array<{ type: "input_text"; text: string } | { type: "input_image"; image_url: string }> };

function buildInput(req: YandeProviderChatRequest): OpenAiResponsesInputItem[] {
  const history: OpenAiResponsesInputItem[] = req.history.map((m) => ({ role: m.role, content: m.content }));
  if (!req.images?.length) {
    return [...history, { role: "user", content: req.userMessage }];
  }
  // input_image per the Responses API's multimodal input item shape — a data URL embeds the
  // base64 payload directly rather than requiring a separately-uploaded file, matching how
  // lib/yande/providers/anthropic.ts's own buildMessages embeds images inline today.
  return [
    ...history,
    {
      role: "user",
      content: [
        ...req.images.map((image) => ({ type: "input_image" as const, image_url: `data:${image.mediaType};base64,${image.data}` })),
        { type: "input_text" as const, text: req.userMessage },
      ],
    },
  ];
}

type OpenAiUsage = { input_tokens: number; output_tokens: number; total_tokens?: number };

type OpenAiOutputMessageItem = { type: "message"; role: "assistant"; content: Array<{ type: "output_text"; text: string; annotations?: Array<{ type: string; url?: string; title?: string }> }> };
type OpenAiFunctionCallItem = { type: "function_call"; call_id: string; name: string; arguments: string };
type OpenAiWebSearchCallItem = { type: "web_search_call"; id: string; status: string };
type OpenAiOutputItem = OpenAiOutputMessageItem | OpenAiFunctionCallItem | OpenAiWebSearchCallItem | { type: string; [k: string]: unknown };

type OpenAiResponse = {
  id: string;
  model: string;
  status: "completed" | "incomplete" | "failed" | "in_progress" | "cancelled";
  output: OpenAiOutputItem[];
  usage: OpenAiUsage;
  incomplete_details?: { reason: string } | null;
  error?: { code: string; message: string } | null;
};

async function callResponses(body: Record<string, unknown>, signal?: AbortSignal): Promise<OpenAiResponse> {
  const res = await fetch(`${baseUrl()}/responses`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`OpenAI Responses API request failed (${res.status}): ${text.slice(0, 500)}`);
  }
  return (await res.json()) as OpenAiResponse;
}

/** developers.openai.com/api/docs/guides/tools-connectors-mcp — the `mcp` Responses API tool
 * type, for a caller that supplies MCP server connection details. Additive and unused unless a
 * future caller passes mcpServers — no existing YandeProviderChatRequest field maps to this yet
 * (MCP server/client wiring itself is explicitly out of scope for this branch); exported so that
 * work can plug in a real tool list without re-deriving this shape. */
export function buildMcpTool(server: { serverUrl: string; requireApproval?: "always" | "never" }): Record<string, unknown> {
  return {
    type: "mcp",
    server_url: server.serverUrl,
    require_approval: server.requireApproval ?? "always",
  };
}

function extractText(output: OpenAiOutputItem[]): string {
  return output
    .filter((item): item is OpenAiOutputMessageItem => item.type === "message")
    .flatMap((item) => item.content.filter((c) => c.type === "output_text").map((c) => c.text))
    .join("\n")
    .trim();
}

function extractCitations(output: OpenAiOutputItem[]): { citations: YandeProviderCitation[]; webSearchFailed: boolean } {
  // developers.openai.com's web_search tool surfaces results as annotations on the output_text
  // content item (url_citation annotations), not as a separate top-level field — mirrors
  // lib/yande/providers/anthropic.ts's own https(s)-only / no-embedded-credentials validation.
  const citations: YandeProviderCitation[] = [];
  let sawWebSearchCall = false;
  for (const item of output) {
    if (item.type === "web_search_call") sawWebSearchCall = true;
    if (item.type !== "message") continue;
    for (const content of (item as OpenAiOutputMessageItem).content) {
      for (const annotation of content.annotations ?? []) {
        if (annotation.type !== "url_citation" || !annotation.url) continue;
        try {
          const url = new URL(annotation.url);
          if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) continue;
          citations.push({ url: url.href, title: annotation.title?.slice(0, 240) || url.hostname });
        } catch {
          /* Do not surface a malformed provider URL. */
        }
      }
    }
  }
  return { citations, webSearchFailed: sawWebSearchCall && citations.length === 0 };
}

export const openAiProvider: YandeProvider = {
  id: "openai",
  // Declares what this adapter is BUILT to serve once registered and live-verified — this array
  // is read by nothing today (router.ts does not import openAiProvider; see this file's module
  // doc). It is not a claim that Yandé serves these capabilities via OpenAI right now.
  capabilities: ["reasoning", "coding", "visual_understanding", "image_generation"] satisfies readonly YandeCapability[],

  async chat(req: YandeProviderChatRequest): Promise<YandeProviderChatResponse> {
    if (!openAiConfigured()) throw new Error("OpenAI is not configured on this server (missing OPENAI_API_KEY).");
    const input = buildInput(req);
    const body: Record<string, unknown> = {
      model: req.model,
      instructions: req.system,
      input,
      max_output_tokens: req.maxTokens,
      ...(req.thinking ? { reasoning: { effort: toReasoningEffort(req.thinking) } } : {}),
      ...(req.webSearch ? { tools: [{ type: "web_search" }] } : {}),
    };
    const timeoutSignal = req.timeoutMs ? AbortSignal.timeout(req.timeoutMs) : undefined;
    const signal = req.signal && timeoutSignal ? AbortSignal.any([req.signal, timeoutSignal]) : (req.signal ?? timeoutSignal);
    const response = await callResponses(body, signal);
    const text = extractText(response.output);
    const { citations, webSearchFailed } = req.webSearch ? extractCitations(response.output) : { citations: undefined, webSearchFailed: undefined };
    return {
      model: response.model,
      text,
      finishedCleanly: response.status === "completed",
      usage: { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens },
      ...(req.webSearch ? { citations, webSearchFailed } : {}),
    };
  },

  async structured(req: YandeProviderStructuredRequest): Promise<YandeProviderStructuredResponse> {
    if (!openAiConfigured()) throw new Error("OpenAI is not configured on this server (missing OPENAI_API_KEY).");
    // Forced single function call — the same "force exactly one named tool" pattern
    // lib/yande/providers/anthropic.ts uses via tool_choice, so both providers guarantee
    // schema-shaped output the same way rather than each caller learning two different idioms.
    // (OpenAI's Structured Outputs feature also supports `text.format: {type:"json_schema"}`
    // directly on the message text; forced function-calling is used here for parity with the
    // existing Anthropic adapter's toolName-based contract, not because it is OpenAI's only
    // option — see developers.openai.com/api/docs/api-reference/responses for both.)
    const body = {
      model: req.model,
      instructions: req.system,
      input: [{ role: "user" as const, content: `DATA\n${JSON.stringify(req.data)}` }],
      max_output_tokens: req.maxTokens,
      tools: [
        {
          type: "function",
          name: req.toolName,
          description: "Return the result without executing any change.",
          parameters: req.jsonSchema,
          strict: true,
        },
      ],
      tool_choice: { type: "function", name: req.toolName },
    };
    const response = await callResponses(body, req.signal);
    const usage = { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens };
    if (response.status !== "completed") {
      throw new YandeProviderError(`OpenAI did not complete a structured result (status: ${response.status}).`, usage);
    }
    const calls = response.output.filter((item): item is OpenAiFunctionCallItem => item.type === "function_call");
    if (calls.length !== 1 || calls[0].name !== req.toolName || calls[0].arguments.length > MAX_STRUCTURED_OUTPUT_BYTES) {
      throw new YandeProviderError("OpenAI's response was incompatible.", usage);
    }
    let rawOutput: unknown;
    try {
      rawOutput = JSON.parse(calls[0].arguments);
    } catch {
      throw new YandeProviderError("OpenAI's structured response was not valid JSON.", usage);
    }
    return { model: response.model, rawOutput, usage };
  },
};

/**
 * CANCELLATION / RECOVERY, additive — not part of the synchronous YandeProvider interface (which
 * has no cancel method; Anthropic has no equivalent of OpenAI's background-response mode). Two
 * distinct mechanisms, both documented:
 *
 * 1. In-flight abort: both chat() and structured() above already accept/combine an AbortSignal
 *    (req.signal, and chat()'s own timeout), matching the gateway's existing pattern of passing
 *    `signal` through yandeStructured today. Aborting mid-request simply fails the fetch; no
 *    further OpenAI-side cleanup is needed for a synchronous (non-background) call.
 * 2. Background-mode cancellation: developers.openai.com/api/docs/api-reference/responses
 *    documents `POST /responses/{response_id}/cancel`, restricted to responses created with
 *    `background: true` — relevant for a long-running Astra/Sol call (e.g. heavy reasoning or an
 *    agentic tool loop) that should survive a disconnect and be cancellable without holding a
 *    live HTTP connection open. Neither this codebase's YandeProviderChatRequest nor any current
 *    caller requests background mode yet, so this is exposed as its own function rather than
 *    wired into chat()/structured() — wiring it in is a real interface change (a provider would
 *    need to return a response id before completion) that belongs to live-integration work, not
 *    this prep branch.
 */
export async function cancelOpenAiResponse(responseId: string): Promise<{ id: string; status: string }> {
  if (!openAiConfigured()) throw new Error("OpenAI is not configured on this server (missing OPENAI_API_KEY).");
  const res = await fetch(`${baseUrl()}/responses/${encodeURIComponent(responseId)}/cancel`, {
    method: "POST",
    headers: headers(),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`OpenAI cancel request failed (${res.status}): ${text.slice(0, 500)}`);
  }
  const body = (await res.json()) as { id: string; status: string };
  return { id: body.id, status: body.status };
}

/**
 * STREAMING, additive and documented-only — the YandeProvider interface's chat()/structured()
 * are both single-shot Promise-returning methods; neither Yandé caller today consumes an
 * incremental stream, so this is not wired into the YandeProvider contract (a genuine interface
 * change, deferred to live-integration work, same as cancelOpenAiResponse above). Exposed as a
 * standalone async generator so a future streaming UI caller has a real, documented starting
 * point instead of re-deriving the SSE event shape from scratch.
 *
 * developers.openai.com/api/docs/guides/streaming-responses: set `stream: true`; the API returns
 * Server-Sent Events, one JSON-encoded typed event per line (`response.created`,
 * `response.output_text.delta`, `response.completed`, `error`, etc.). This implementation only
 * surfaces the one event type a plain "stream the reply text" caller needs
 * (`response.output_text.delta`'s `delta` field) plus the terminal `response.completed` /
 * `error` events — not the full event taxonomy, which a richer future caller can add to.
 */
export async function* openAiChatStream(
  req: YandeProviderChatRequest,
): AsyncGenerator<{ type: "delta"; text: string } | { type: "done"; usage: { inputTokens: number; outputTokens: number } }> {
  if (!openAiConfigured()) throw new Error("OpenAI is not configured on this server (missing OPENAI_API_KEY).");
  const body = {
    model: req.model,
    instructions: req.system,
    input: buildInput(req),
    max_output_tokens: req.maxTokens,
    stream: true,
  };
  const res = await fetch(`${baseUrl()}/responses`, { method: "POST", headers: headers(), body: JSON.stringify(body), signal: req.signal });
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => "");
    throw new Error(`OpenAI streaming request failed (${res.status}): ${text.slice(0, 500)}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice("data:".length).trim();
        if (!payload || payload === "[DONE]") continue;
        const event = JSON.parse(payload) as { type: string; delta?: string; response?: OpenAiResponse };
        if (event.type === "response.output_text.delta" && event.delta) {
          yield { type: "delta", text: event.delta };
        } else if (event.type === "response.completed" && event.response) {
          yield { type: "done", usage: { inputTokens: event.response.usage.input_tokens, outputTokens: event.response.usage.output_tokens } };
        } else if (event.type === "error") {
          throw new Error(`OpenAI stream error event: ${JSON.stringify(event)}`);
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}
