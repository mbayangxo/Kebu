/**
 * Kebu Creative Quality Laboratory — type shapes (queue item from the AI-Native directive's
 * "Establish the Kebu Creative Quality Laboratory" section; see
 * docs/KEBU_CREATIVE_QUALITY_LAB.md for the methodology, the real run results, and the real
 * findings). This file defines the harness's data shapes; it does not itself call any model.
 *
 * Five run modes are modeled, per the directive's own list. Only two were executed for real
 * this round — the other three are structurally present (so the harness doesn't need a redesign
 * once they become executable) but every value for them is a typed MOCK, never a live result:
 *
 *   - "claude_independent"    — REAL this round: Claude (this agent) producing free-form output
 *                               with no Kebu tool constraints at all.
 *   - "claude_through_kebu"   — REAL this round: Claude (this agent) producing output expressed
 *                               ONLY as real D32 tool calls (capability + patch), against the
 *                               real schemas in lib/yande/*-edit.ts (originally read read-only
 *                               from work/d32-creative-director-yande-access before that branch
 *                               merged into canonical mid-round; re-pointed to the real, now-
 *                               merged files — see tests/quality-lab/structural-findings.test.ts).
 *   - "astra_independent"     — MOCKED. No OPENAI_API_KEY exists in this sandbox (confirmed,
 *                               `env | grep -i OPENAI` empty) — this is a structural placeholder
 *                               only, never reported as a real Astra output.
 *   - "astra_through_kebu"    — MOCKED, for the same reason, AND flagged as architecturally
 *                               unresolved independent of the credential: every verified Astra
 *                               creative demonstration produces free-form code, never a
 *                               structured design-document object
 *                               (docs/KEBU_ASTRA_AND_CREATIVE_TECH_RESEARCH_2026-12-29.md §1.12)
 *                               — so "Astra through Kebu" cannot even be defined as "the same
 *                               prompt, translated into D32 patch calls" the way Claude's own
 *                               through-Kebu run can, until that translation problem is solved.
 *                               This mode's mock says so explicitly rather than inventing a
 *                               plausible-looking patch sequence Astra was never shown to produce.
 *   - "coordinated_multi_model" — MOCKED, for the same credential reason; not attempted.
 */

export type RunMode =
  | "claude_independent"
  | "claude_through_kebu"
  | "astra_independent"
  | "astra_through_kebu"
  | "coordinated_multi_model";

export interface CreativeBrief {
  id: string;
  title: string;
  prompt: string;
  /** What a human reviewer should look for — stated up front so scoring isn't retrofitted to whatever each run happened to produce. */
  successSignals: string[];
}

/** Which rubric dimensions can be scored by a script/static check today, vs. genuinely need a human (or, as a clearly-labeled weaker proxy, an LLM judge) — stated once here rather than re-litigated per run. See docs/KEBU_CREATIVE_QUALITY_LAB.md §"Rubric" for the reasoning behind each classification. */
export type Automatability = "automatable" | "partially_automatable" | "human_or_llm_judge_only";

export interface RubricDimension {
  key:
    | "creative_quality"
    | "originality"
    | "animation_quality"
    | "responsiveness"
    | "functionality"
    | "native_editability"
    | "accessibility"
    | "performance"
    | "generation_cost"
    | "reliability";
  automatability: Automatability;
  note: string;
}

export interface RunArtifact {
  mode: RunMode;
  briefId: string;
  /** True for every "astra_*"/"coordinated_multi_model" run this round. A run artifact with mocked:true must never be presented as a real model output anywhere this harness's output is consumed. */
  mocked: boolean;
  /** Where the actual produced content lives, relative to lib/quality-lab/. */
  artifactPath: string;
  /** For "claude_through_kebu" only: the real D32 capability names actually used, read from work/d32-creative-director-yande-access at the commit this harness cites. Empty for "claude_independent" (uses none) and for any mocked mode. */
  d32CapabilitiesUsed: string[];
  /** Concrete techniques the brief would want that this run's mode structurally could NOT reach — the "name the specific constraint" requirement. Empty only when genuinely nothing was dropped. */
  droppedTechniques: Array<{ technique: string; reason: string }>;
}

export interface DimensionScore {
  dimension: RubricDimension["key"];
  /** 0-5. For a human_or_llm_judge_only dimension, this is this agent's own LLM-judge estimate — explicitly NOT a substitute for real human/owner creative review (see docs/product/KEBU_CREATIVE_QUALITY_ACCEPTANCE_GATE.md's own rule that final creative approval belongs to the owner alone). */
  score: number | null;
  /** Always required when automatability is human_or_llm_judge_only — a number with no stated reasoning is not a real score. */
  reasoning: string;
  scoredBy: "static_check" | "llm_judge_this_agent" | "not_scored_this_round";
}

export interface RunResult {
  artifact: RunArtifact;
  scores: DimensionScore[];
}
