import type { RubricDimension } from "./types";

/**
 * The 10 dimensions the directive named, each classified by how it was actually scored this
 * round — not an abstract claim about what's "possible in principle," but what this lab did
 * or honestly could not do without a real render target, a real model API call, or a real human
 * reviewer. See docs/KEBU_CREATIVE_QUALITY_LAB.md for the full reasoning and the real scores.
 */
export const QUALITY_LAB_RUBRIC: RubricDimension[] = [
  {
    key: "creative_quality",
    automatability: "human_or_llm_judge_only",
    note: "No rigorous automated proxy exists for 'is this a good creative decision.' Scored this round by this agent acting as an LLM judge — an explicitly weaker, provisional stand-in for real human/owner review, never presented as equivalent to it.",
  },
  {
    key: "originality",
    automatability: "human_or_llm_judge_only",
    note: "Same reasoning as creative_quality. A plagiarism/similarity checker could catch verbatim copying, but 'originality' as the directive means it (a fresh creative choice, not a generic template) is a judgment call.",
  },
  {
    key: "animation_quality",
    automatability: "human_or_llm_judge_only",
    note: "The underlying numeric values (duration/easing/distance) are inspectable mechanically, but whether the resulting MOTION feels good is not reducible to those numbers without actually watching it render.",
  },
  {
    key: "responsiveness",
    automatability: "partially_automatable",
    note: "A real multi-viewport Playwright screenshot pass (the same mechanism lib/generation/engine.ts already uses) would make this automatable for real. NOT executed this round — no run artifact here was actually rendered in a browser; scored as not_scored_this_round rather than guessed.",
  },
  {
    key: "functionality",
    automatability: "partially_automatable",
    note: "Whether an artifact parses/validates is a real static check this lab DID run (see tests/quality-lab/). Whether it behaves correctly at runtime (e.g. the scroll listener actually firing) needs a real browser — not executed this round.",
  },
  {
    key: "native_editability",
    automatability: "automatable",
    note: "A purely structural question this lab answers with certainty for every real run: is the output a declarative patch against a known, Builder-editable schema, or free-form code a Builder UI has no field for at all?",
  },
  {
    key: "accessibility",
    automatability: "partially_automatable",
    note: "Structural checks (prefers-reduced-motion present, aria-label present, semantic heading tag used) are real and were run. A full WCAG pass (contrast ratios, focus order, screen-reader behavior) needs either axe-core against a real render or a human — not executed this round.",
  },
  {
    key: "performance",
    automatability: "partially_automatable",
    note: "Lighthouse/paint-timing metrics need a real render target (a deployed page or a local dev server under Playwright). Not executed this round — scored not_scored_this_round, not guessed from reading the code.",
  },
  {
    key: "generation_cost",
    automatability: "automatable",
    note: "Normally the single MOST mechanically automatable dimension (token counts + provider pricing) — but it requires a real, metered API call. This round's real runs were produced directly by this agent (not via a billed API call Kebu's own code made), so there is no real number to report; reported as not_scored_this_round rather than a fabricated estimate. This is the dimension most ready to become real the moment either a live Claude-via-gateway run or a live Astra run exists.",
  },
  {
    key: "reliability",
    automatability: "automatable",
    note: "Needs N repeated trials of the same brief to measure variance/failure rate. This round ran each brief once per mode — a single success is not a reliability measurement; reported as not_scored_this_round.",
  },
];
