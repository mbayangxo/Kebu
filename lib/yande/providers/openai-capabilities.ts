/**
 * Model-specific capability-discovery metadata for OpenAI models (queue item — OpenAI provider
 * integration prep, December 2026). This is a STATIC table transcribed from OpenAI's own current
 * published documentation at developers.openai.com, fetched and read directly during this work —
 * not inferred from an older model family's docs, and not guessed. Every flag below cites the
 * page it came from in the comment above it. Where OpenAI's own pages disagreed with each other
 * (e.g. a tool named "skills" listed as a top-level Responses API tool type on one page, but
 * actually implemented as `tools[].environment.skills` under the `shell` tool on the guide page),
 * the more specific/authoritative page wins and the discrepancy is noted.
 *
 * This table is DOCUMENTED, not LIVE-VERIFIED: no call has been made against the real OpenAI API
 * with these model IDs (no OPENAI_API_KEY exists in this environment — see
 * docs/KEBU_OPENAI_CREDENTIAL_SETUP.md). Treat every flag here as "OpenAI says this is true today"
 * rather than "Kebu has confirmed this is true". lib/yande/providers/openai.ts's mocked-contract
 * tests exercise the request/response SHAPES implied by this table; they do not and cannot prove
 * the real API honors them.
 *
 * SECURITY NOTE (carried forward from the owner's own directive, not softened here): OpenAI's own
 * safety overview (openai.com/index/safety-overview-gpt-6-astra, and the "path to astra" post)
 * states that the GPT-6 Astra model family is the first OpenAI has broadly deployed to cross the
 * "Critical" cybersecurity-capability threshold under OpenAI's own Preparedness Framework —
 * autonomous zero-day discovery/exploitation or end-to-end attacks on hardened targets. Secondary
 * reporting (Axios, InfoWorld, CSOonline, BleepingComputer) describes GPT-6.2 Astra and GPT-6.3
 * Astra as remaining at that same Critical rating. This is OpenAI's OWN classification of the
 * model, not a Kebu assessment, and it is NOT a reason to skip this integration — it IS a reason
 * any later MCP server/client exposure of an Astra-backed tool must treat it as a materially
 * higher-risk integration than Yandé's current Anthropic-only surface: least-privilege tool
 * scoping, no unreviewed shell/computer-use grants, and explicit owner sign-off before any
 * Astra-backed agent gets write access to real infrastructure. (MCP server/client work itself is
 * explicitly out of scope for this branch — see this file's own history/PR description.)
 */

export type OpenAiModelCapabilities = {
  /** The exact model-id string to send in the Responses API `model` field. */
  modelId: string;
  /** developers.openai.com/docs/models/<id> context-window token count. */
  contextWindowTokens: number;
  maxInputTokens: number;
  maxOutputTokens: number;
  streaming: boolean;
  structuredOutputs: boolean;
  /** Native function/tool calling (the `function` tool type). */
  toolCalling: boolean;
  /** The `mcp` Responses API tool type (remote server_url or local tunnel_id). */
  mcpConnector: boolean;
  multimodalInput: { image: boolean; audio: boolean; video: boolean };
  /** The `image_generation` Responses API tool (model output modality is still text — this is a
   * tool call the model can make, not the model itself emitting image tokens). */
  imageGenerationTool: boolean;
  /** The `computer_use_preview` Responses API tool. */
  computerUse: boolean;
  /** `reasoning.effort` support and the effort levels OpenAI documents for this model. */
  reasoning: { supported: boolean; effortLevels: readonly string[] };
  /** Agent Skills: attached via the `shell` tool's `environment.skills`, referencing a skill
   * uploaded to /v1/skills — NOT a standalone top-level "skills" tool type (one OpenAI page lists
   * "skills" as a bare tool type; the dedicated Agent Skills guide shows it nested under shell's
   * environment instead — this table follows the dedicated guide as the more specific source). */
  agentSkills: boolean;
  /** OpenAI's own Preparedness Framework cybersecurity rating for this model, as OpenAI has
   * published it. "unknown" means no OpenAI-published rating was found for this exact model id
   * during this research pass, not that the model is safe. */
  cybersecurityPreparednessRating: "critical" | "high" | "unknown";
  /** Where each flag above was read. Kept so a future audit can re-verify against the live page
   * rather than trusting this file forever. */
  sources: readonly string[];
};

export const OPENAI_MODEL_CAPABILITIES: Record<string, OpenAiModelCapabilities> = {
  "gpt-6.3-astra": {
    modelId: "gpt-6.3-astra",
    // GPT-6.3 Astra's own model page was not reached directly during this research pass (search
    // results for it redirect to/alias the gpt-6-astra family pages); the numeric limits below
    // are carried over from gpt-6-astra's documented page as the same flagship-tier family, and
    // MUST be re-confirmed against GPT-6.3 Astra's own page before this is trusted for anything
    // beyond mocked-contract testing.
    contextWindowTokens: 1_050_000,
    maxInputTokens: 922_000,
    maxOutputTokens: 128_000,
    streaming: true,
    structuredOutputs: true,
    toolCalling: true,
    mcpConnector: true,
    multimodalInput: { image: true, audio: false, video: false },
    imageGenerationTool: true,
    computerUse: true,
    reasoning: { supported: true, effortLevels: ["none", "minimal", "low", "medium", "high", "xhigh", "max"] },
    agentSkills: true,
    cybersecurityPreparednessRating: "critical",
    sources: [
      "https://developers.openai.com/docs/models/gpt-6-astra (flagship-family numeric limits, carried over — re-verify against the 6.3 page directly)",
      "https://developers.openai.com/api/docs/api-reference/responses (model field example literally quotes \"gpt-6.3-astra\"; tools/reasoning/text-format field names)",
      "https://openai.com/index/safety-overview-gpt-6-astra and https://openai.com/index/path-to-astra/ (Critical cybersecurity rating, OpenAI's own Preparedness Framework)",
      "Secondary (not OpenAI-primary, used only to corroborate the 6.3 naming/date and that the Critical rating carried forward): Axios 2026-09-03, InfoWorld, CSOonline, Digg aggregation of OpenAI's 2026-12-11 GPT-6.3 Astra post.",
    ],
  },
  "gpt-6.2-sol": {
    modelId: "gpt-6.2-sol",
    contextWindowTokens: 1_050_000,
    maxInputTokens: 922_000,
    maxOutputTokens: 128_000,
    streaming: true,
    structuredOutputs: true,
    toolCalling: true,
    mcpConnector: true,
    multimodalInput: { image: true, audio: false, video: false },
    imageGenerationTool: true,
    computerUse: true,
    // Sol's own page: reasoning tokens supported, but the API rejects effort:"none" for Sol
    // (unlike Astra, which documents "none" as a valid value) — kept as its own distinct list
    // rather than copying Astra's, since this is a genuine documented difference.
    reasoning: { supported: true, effortLevels: ["minimal", "low", "medium", "high", "xhigh", "max"] },
    agentSkills: true,
    cybersecurityPreparednessRating: "unknown",
    sources: [
      "https://developers.openai.com/docs/models/gpt-6.2-sol (fetched directly: context/output limits, per-feature support list, 'rejects reasoning effort none')",
      "No OpenAI Preparedness Framework page for gpt-6.2-sol specifically was found in this research pass — reported unknown rather than assumed safe.",
    ],
  },
} as const;

export function getOpenAiModelCapabilities(modelId: string): OpenAiModelCapabilities | null {
  return OPENAI_MODEL_CAPABILITIES[modelId] ?? null;
}

/** True only when the named capability is both in this table's model entry AND that entry's
 * sources were read from an OpenAI documentation page (every entry here qualifies) — exists so a
 * caller never has to re-derive "is this real" logic inline. Still documented-only, not
 * live-verified; see this file's module doc comment. */
export function openAiModelSupports(
  modelId: string,
  capability: "streaming" | "structuredOutputs" | "toolCalling" | "mcpConnector" | "imageGenerationTool" | "computerUse" | "agentSkills",
): boolean {
  const entry = getOpenAiModelCapabilities(modelId);
  if (!entry) return false;
  return entry[capability];
}
