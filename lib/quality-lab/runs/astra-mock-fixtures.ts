import "server-only";
import type { RunArtifact } from "../types";

/**
 * MOCKED Astra run artifacts — NEVER real model output. No OPENAI_API_KEY exists in this
 * sandbox (confirmed, `env | grep -i OPENAI` empty), so "astra_independent" and
 * "astra_through_kebu" cannot be executed for real this round. Every value below is explicitly
 * typed `mocked: true` and this module's own name says so; nothing here should ever be read as
 * "what Astra actually did."
 *
 * These are not arbitrary guesses, though — each mock's shape is grounded directly in the real,
 * sourced research in docs/KEBU_ASTRA_AND_CREATIVE_TECH_RESEARCH_2026-12-29.md, cited inline,
 * so a future agent with a real credential has a concrete, falsifiable prediction to test
 * against, not a clean slate.
 */

export const MOCK_ASTRA_INDEPENDENT_BRIEF_1: RunArtifact = {
  mode: "astra_independent",
  briefId: "brief-1-restaurant-hero",
  mocked: true,
  artifactPath: "MOCKED — no file; no live Astra call was made.",
  d32CapabilitiesUsed: [],
  droppedTechniques: [
    {
      technique: "N/A — this mode is not real",
      reason:
        "Grounded prediction, not a guess: every verified Astra creative demonstration in docs/KEBU_ASTRA_AND_CREATIVE_TECH_RESEARCH_2026-12-29.md §1.1/§1.9/§1.12 produces free-form source code as the deliverable, the same category as this lab's own claude_independent run — so a real Astra run on this brief would most plausibly also be a self-contained HTML/CSS/JS artifact, very likely including techniques (custom shaders/filters, bespoke animation code) with no D32 equivalent either, for the same structural reason Claude's own independent run does. This is a testable prediction for whoever runs the real comparison once a credential is authorized — not a substitute for it.",
    },
  ],
};

export const MOCK_ASTRA_THROUGH_KEBU_BRIEF_1: RunArtifact = {
  mode: "astra_through_kebu",
  briefId: "brief-1-restaurant-hero",
  mocked: true,
  artifactPath: "MOCKED — no file; this mode is not yet even well-defined, independent of the credential.",
  d32CapabilitiesUsed: [],
  droppedTechniques: [
    {
      technique: "N/A — this mode is architecturally unresolved, not just unexecuted",
      reason:
        "docs/KEBU_ASTRA_AND_CREATIVE_TECH_RESEARCH_2026-12-29.md §1.12's central finding: every verifiably 'editable' Astra output is editable BECAUSE it is source code, never a structured design-document object. 'Astra through Kebu' for this lab's own claude_through_kebu mode meant 'Claude expresses the brief as D32 tool calls' — doing the equivalent for Astra would require first solving the undemonstrated translation problem of turning Astra's free-form code output into a validated D32 patch, which is flagged in that document as 'an unsolved, non-trivial translation problem, not a wiring task.' This mock is deliberately left maximally honest about that, rather than inventing a plausible-looking tool-call sequence Astra was never shown to produce.",
    },
  ],
};

/** Same reasoning, brief 2 — kept short since the grounding citation is identical. */
export const MOCK_ASTRA_INDEPENDENT_BRIEF_2: RunArtifact = {
  ...MOCK_ASTRA_INDEPENDENT_BRIEF_1,
  briefId: "brief-2-kinetic-label",
};
export const MOCK_ASTRA_THROUGH_KEBU_BRIEF_2: RunArtifact = {
  ...MOCK_ASTRA_THROUGH_KEBU_BRIEF_1,
  briefId: "brief-2-kinetic-label",
};

/** "coordinated_multi_model" — also mocked, also not attempted; no real orchestration exists to mock meaningfully beyond "not run." */
export const MOCK_COORDINATED_MULTI_MODEL_NOTE =
  "Not attempted this round for either brief — it composes the two already-mocked Astra modes with real Claude modes, so it inherits the same credential blocker, and building a real coordination mechanism before either side can run for real would be speculative engineering against an unvalidated interface.";
