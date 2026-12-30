import type { RunResult } from "./types";

/**
 * The real scored results for this round's two REAL run modes (claude_independent,
 * claude_through_kebu) across both briefs. Every `human_or_llm_judge_only` score below is
 * `scoredBy: "llm_judge_this_agent"` — this agent's own provisional judgment, explicitly not a
 * substitute for the owner's real creative approval (see
 * docs/KEBU_CREATIVE_QUALITY_ACCEPTANCE_GATE.md's "final creative approval belongs to the owner
 * alone"). Every dimension this lab could not actually measure this round (no real browser
 * render, no real metered API call, no repeated-trial reliability measurement) is honestly
 * `not_scored_this_round` with `score: null`, never a guessed number.
 */
export const QUALITY_LAB_SCORES: RunResult[] = [
  {
    artifact: {
      mode: "claude_independent",
      briefId: "brief-1-restaurant-hero",
      mocked: false,
      artifactPath: "runs/brief1-restaurant-hero.claude-independent.html",
      d32CapabilitiesUsed: [],
      droppedTechniques: [],
    },
    scores: [
      { dimension: "creative_quality", score: 4, scoredBy: "llm_judge_this_agent", reasoning: "The custom overshoot easing + radial-gradient warm mask genuinely reads as a deliberate, premium choice, and the scrim gradient is restrained rather than garish." },
      { dimension: "originality", score: 3, scoredBy: "llm_judge_this_agent", reasoning: "Full-bleed-photo-hero-with-parallax is a common genre convention; the specific easing+mask combination is a nice but incremental touch, not a structurally novel idea." },
      { dimension: "animation_quality", score: 4, scoredBy: "llm_judge_this_agent", reasoning: "The clip-path wipe + overshoot settle reads as intentional and controlled; the reduced-motion fallback is correct and complete." },
      { dimension: "responsiveness", score: null, scoredBy: "not_scored_this_round", reasoning: "No real multi-viewport render was performed this round." },
      { dimension: "functionality", score: 4, scoredBy: "static_check", reasoning: "Parses as valid HTML5; the scroll-driven parallax JS is simple, clamped, and passive — not verified at runtime in a real browser this round." },
      { dimension: "native_editability", score: 0, scoredBy: "static_check", reasoning: "Raw HTML/CSS/JS with no relationship to any Kebu schema — a Builder customer gets no drag handles on any of it; it would have to live in an unmanaged code block, if at all." },
      { dimension: "accessibility", score: 3, scoredBy: "static_check", reasoning: "Has a real, correct prefers-reduced-motion fallback; no other interactive elements to assess; not a full WCAG pass." },
      { dimension: "performance", score: null, scoredBy: "not_scored_this_round", reasoning: "No Lighthouse/paint-timing measurement was run against a real render target this round." },
      { dimension: "generation_cost", score: null, scoredBy: "not_scored_this_round", reasoning: "Produced directly by this agent, not via a billed Kebu-gateway API call — there is no real token/cost number to report." },
      { dimension: "reliability", score: null, scoredBy: "not_scored_this_round", reasoning: "Ran once; reliability needs repeated trials, which this round's budget did not include." },
    ],
  },
  {
    artifact: {
      mode: "claude_through_kebu",
      briefId: "brief-1-restaurant-hero",
      mocked: false,
      artifactPath: "runs/brief1-restaurant-hero.claude-through-kebu.json",
      d32CapabilitiesUsed: ["motion", "parallax"],
      droppedTechniques: [
        { technique: "Radial-gradient mask / saturation+contrast filter on the photo", reason: "No D32 capability exposes an element's paint/filter pipeline at all." },
        { technique: "Clip-path wipe entrance composed with a Y-axis settle", reason: "motion-edit.ts's preset is a closed 8-value enum; none represent a clip-path reveal, and presets cannot be composed from primitives." },
      ],
    },
    scores: [
      { dimension: "creative_quality", score: 3, scoredBy: "llm_judge_this_agent", reasoning: "The rise+ease-out entrance and clamped parallax are competent and on-brief, but visibly flatter/safer than the independent run's overshoot+mask treatment — a real, felt gap traceable to the two documented dropped techniques." },
      { dimension: "originality", score: 2, scoredBy: "llm_judge_this_agent", reasoning: "This lands close to the generic 'fade/rise on scroll' convention already common on many sites; the closed easing/preset enums actively push toward convention rather than away from it." },
      { dimension: "animation_quality", score: 3, scoredBy: "llm_judge_this_agent", reasoning: "The entrance itself is fine but unremarkable; the parallax drift sub-piece is as well-tuned as the independent run's, since that specific technique has a direct schema equivalent." },
      { dimension: "responsiveness", score: null, scoredBy: "not_scored_this_round", reasoning: "No real multi-viewport render was performed this round." },
      { dimension: "functionality", score: 5, scoredBy: "static_check", reasoning: "Both patches validate against a hand-mirrored copy of the real Zod field bounds read from lib/yande/parallax-edit.ts and lib/yande/motion-edit.ts (see tests/quality-lab/) — every field name and numeric bound matches the real schema." },
      { dimension: "native_editability", score: 5, scoredBy: "static_check", reasoning: "This is exactly the shape D32's tools produce — a bounded patch to an existing primitive's own settings, directly representable by the real Builder inspector controls (parallax-controls.tsx/motion-controls.tsx) with zero translation needed." },
      { dimension: "accessibility", score: 4, scoredBy: "static_check", reasoning: "reducedMotion:'static' is a real, schema-enforced accessibility behavior — arguably more reliably correct than the independent run's own hand-written media query, since it's validated server-side rather than hand-authored CSS that could be forgotten." },
      { dimension: "performance", score: null, scoredBy: "not_scored_this_round", reasoning: "No render target this round." },
      { dimension: "generation_cost", score: null, scoredBy: "not_scored_this_round", reasoning: "No billed API call this round." },
      { dimension: "reliability", score: null, scoredBy: "not_scored_this_round", reasoning: "Single trial only." },
    ],
  },
  {
    artifact: {
      mode: "claude_independent",
      briefId: "brief-2-kinetic-label",
      mocked: false,
      artifactPath: "runs/brief2-kinetic-label.claude-independent.html",
      d32CapabilitiesUsed: [],
      droppedTechniques: [],
    },
    scores: [
      { dimension: "creative_quality", score: 4, scoredBy: "llm_judge_this_agent", reasoning: "The per-letter stagger with blur-in and a slight scaleY squeeze genuinely reads as theatrical and produced, closely matching the brief's own stated feeling." },
      { dimension: "originality", score: 3, scoredBy: "llm_judge_this_agent", reasoning: "Letter-stagger reveals are a known award-site pattern; the blur+scaleY combination and odd/even duration variance are a decent specific touch rather than a generic timing." },
      { dimension: "animation_quality", score: 4, scoredBy: "llm_judge_this_agent", reasoning: "Varied per-letter duration (not every letter on the identical curve) is an authentic, deliberate-feeling detail the brief explicitly asked for." },
      { dimension: "responsiveness", score: null, scoredBy: "not_scored_this_round", reasoning: "No real multi-viewport render this round." },
      { dimension: "functionality", score: 4, scoredBy: "static_check", reasoning: "Valid HTML, clean per-letter keyframe/delay logic, reduced-motion fallback present; not verified at runtime in a real browser this round." },
      { dimension: "native_editability", score: 0, scoredBy: "static_check", reasoning: "Raw HTML/CSS with per-span inline custom properties — no relationship to any Kebu schema at all." },
      { dimension: "accessibility", score: 3, scoredBy: "static_check", reasoning: "Correctly uses aria-label on the h1 so the visually-split letters collapse back to one readable word ('DKLNS') for assistive tech; reduced-motion fallback present." },
      { dimension: "performance", score: null, scoredBy: "not_scored_this_round", reasoning: "No render target this round." },
      { dimension: "generation_cost", score: null, scoredBy: "not_scored_this_round", reasoning: "No billed API call this round." },
      { dimension: "reliability", score: null, scoredBy: "not_scored_this_round", reasoning: "Single trial only." },
    ],
  },
  {
    artifact: {
      mode: "claude_through_kebu",
      briefId: "brief-2-kinetic-label",
      mocked: false,
      artifactPath: "runs/brief2-kinetic-label.claude-through-kebu.json",
      d32CapabilitiesUsed: ["motion"],
      droppedTechniques: [
        { technique: "Per-letter staggered entrance with independently varied timing/easing", reason: "Confirmed structurally absent from all 12 real D32 capabilities — no schema in the registry has an array-of-sub-items-with-independent-timing shape for text content." },
      ],
    },
    scores: [
      { dimension: "creative_quality", score: 1, scoredBy: "llm_judge_this_agent", reasoning: "The brief's defining ask (a real stagger) is structurally unmet; the fallback single-block zoom is a generic substitute that the run's own artifact explicitly flags as a different effect, not a smaller version of the one asked for." },
      { dimension: "originality", score: 1, scoredBy: "llm_judge_this_agent", reasoning: "A single-block zoom-in on page load is about as generic as entrance animation gets." },
      { dimension: "animation_quality", score: 1, scoredBy: "llm_judge_this_agent", reasoning: "Technically clean, but doesn't address the actual creative ask (stagger) at all, so it cannot be scored as satisfying the brief's motion requirement." },
      { dimension: "responsiveness", score: null, scoredBy: "not_scored_this_round", reasoning: "No real render this round." },
      { dimension: "functionality", score: 5, scoredBy: "static_check", reasoning: "The fallback patch itself validates cleanly against the real motionEditPatchSchema bounds." },
      { dimension: "native_editability", score: 5, scoredBy: "static_check", reasoning: "The fallback IS natively editable through the real Builder motion inspector — but this is editability of the WRONG effect; a high editability score on the wrong deliverable is not the same as having met the brief, which is exactly why this lab reports creative_quality separately rather than letting a high editability score imply the brief was satisfied." },
      { dimension: "accessibility", score: 3, scoredBy: "static_check", reasoning: "No special accessibility concern either way for a single-element motion preset." },
      { dimension: "performance", score: null, scoredBy: "not_scored_this_round", reasoning: "No render target this round." },
      { dimension: "generation_cost", score: null, scoredBy: "not_scored_this_round", reasoning: "No billed API call this round." },
      { dimension: "reliability", score: null, scoredBy: "not_scored_this_round", reasoning: "Single trial only." },
    ],
  },
];
