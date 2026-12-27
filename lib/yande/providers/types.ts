import type { YandeCapability } from "@/lib/yande/capabilities";

/**
 * The provider-neutral request/response shapes every YandeProvider implementation speaks.
 * Deliberately plain data — no Anthropic SDK types leak through here — so a second provider
 * (a local model, or another hosted one) implements the same interface without taking on
 * Anthropic's own type shapes. lib/yande/providers/anthropic.ts is the adapter that translates
 * between this neutral shape and the real Anthropic SDK; any future provider writes its own
 * adapter the same way.
 */

export type YandeProviderChatMessage = { role: "user" | "assistant"; content: string };
export type YandeProviderImageRef = { data: string; mediaType: "image/jpeg" | "image/png" | "image/webp" };

/** Neutral stand-in for a provider's own extended-reasoning config — "adaptive" (the provider
 * decides how much to think) or a fixed token budget. Not every provider has an equivalent;
 * one without it simply ignores this field. */
export type YandeProviderThinkingConfig = { mode: "adaptive" } | { mode: "enabled"; budgetTokens: number };

export type YandeProviderChatRequest = {
  model: string;
  system: string;
  /** Prior turns, oldest first — does not include the current user turn. */
  history: YandeProviderChatMessage[];
  userMessage: string;
  images?: YandeProviderImageRef[];
  maxTokens: number;
  thinking?: YandeProviderThinkingConfig;
  webSearch?: boolean;
  timeoutMs: number;
  signal?: AbortSignal;
};

export type YandeProviderCitation = { url: string; title: string };

export type YandeProviderChatResponse = {
  model: string;
  text: string;
  /** True when the provider finished its own turn normally (not truncated, cut off or refused). */
  finishedCleanly: boolean;
  usage: { inputTokens: number; outputTokens: number };
  /** Present only when webSearch was requested. */
  citations?: YandeProviderCitation[];
  webSearchFailed?: boolean;
};

export type YandeProviderStructuredRequest = {
  model: string;
  system: string;
  images?: YandeProviderImageRef[];
  data: unknown;
  /** Already-converted JSON Schema (e.g. zod's z.toJSONSchema output) — schema conversion is
   * provider-neutral and stays the caller's job, not any one provider's. */
  jsonSchema: Record<string, unknown>;
  toolName: string;
  maxTokens: number;
  signal?: AbortSignal;
};

export type YandeProviderStructuredResponse = {
  model: string;
  /** The provider's raw structured payload — the caller validates it against its own zod
   * schema; a provider only guarantees it tried to return schema-shaped output, not that the
   * shape is correct. */
  rawOutput: unknown;
  usage: { inputTokens: number; outputTokens: number };
};

/**
 * Thrown by a provider's structured() when the call itself succeeded (real tokens were spent)
 * but the response failed validation (wrong stop reason, wrong tool, bad shape) — carries the
 * real usage so the caller can still record accurate token counts on this failure, exactly as
 * the pre-provider-refactor code did by capturing usage before validating the response.
 */
export class YandeProviderError extends Error {
  readonly usage: { inputTokens: number; outputTokens: number };
  constructor(message: string, usage: { inputTokens: number; outputTokens: number }) {
    super(message);
    this.name = "YandeProviderError";
    this.usage = usage;
  }
}

export interface YandeProvider {
  readonly id: string;
  readonly capabilities: readonly YandeCapability[];
  chat(req: YandeProviderChatRequest): Promise<YandeProviderChatResponse>;
  structured(req: YandeProviderStructuredRequest): Promise<YandeProviderStructuredResponse>;
}
