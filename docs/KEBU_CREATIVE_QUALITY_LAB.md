# Kebu Creative Quality Laboratory (D55)

**Status: real harness, real Claude-vs-Claude-through-Kebu comparison run for two briefs this round. Astra's two slots and the coordinated-multi-model slot are structurally present but MOCKED — no OpenAI credential exists in this sandbox (`env | grep -i OPENAI` empty, confirmed). No mocked value is ever reported as a real model output anywhere in this lab.**

Code: `lib/quality-lab/` (types, briefs, rubric, real run artifacts, real scores). Tests: `tests/quality-lab/structural-findings.test.ts` — mechanically verifies the claims below, not just asserts them in prose.

## What this answers, and what it doesn't yet

The directive asked for a benchmarking harness comparing Astra-independent / Claude-independent / Astra-through-Kebu / Claude-through-Kebu / coordinated-multi-model, with Astra's two slots explicitly allowed to be mocked this round. **The real, immediately useful output is the Claude-vs-Claude-through-Kebu comparison, run for real on real briefs — that is what this document reports.** It does not and cannot report a real Astra number this round; see "Astra's mocked slots" below for exactly what is and isn't claimed instead.

## Methodology

Two identical creative briefs (`lib/quality-lab/briefs.ts`), each run in two real modes by this agent:

- **`claude_independent`** — free-form code, zero Kebu tool constraints. The same category of output every verified GPT-6.3 Astra creative demonstration also produces (`docs/KEBU_ASTRA_AND_CREATIVE_TECH_RESEARCH_2026-12-29.md` §1.12), which is part of why this comparison is useful even without a live Astra run: it isolates "what does an unconstrained model do with this brief" from "which unconstrained model."
- **`claude_through_kebu`** — the same brief, expressed *only* as real D32 tool calls (`capability` + a patch against the real, bounded Zod schema), reusing the actual 12-capability registry (`lib/yande/creative-tools-registry.ts`) that landed on canonical mid-round (see "A correction made mid-round" below).

Brief 1 ("restaurant hero") exercises value-patch capabilities already reasonably well covered (`parallax`, `motion`). Brief 2 ("kinetic label hero") was chosen *because* `lib/yande/motion-edit.ts`'s own doc comment already flags letter/word stagger as deliberately excluded — a known gap, picked deliberately so the comparison includes at least one brief with a hard "no" answer, not only "a narrower yes."

## A correction made mid-round

This lab was designed and the first two runs were written while `work/d32-creative-director-yande-access` (the real 12-capability registry) was still unmerged, so `claude_through_kebu`'s patches were checked against a hand-copied *mirror* of `lib/yande/parallax-edit.ts`/`motion-edit.ts`'s real schemas, with the source commit cited. That branch merged into canonical (`48849ace`) while this work was in progress. Per this task's own instruction to check and re-point, `tests/quality-lab/structural-findings.test.ts` now imports `parallaxEditPatchSchema`/`motionEditPatchSchema` **directly** from `lib/yande/` — the mirror is gone. The run artifacts and findings below were unaffected (the mirror matched the real files byte-for-byte), but the validation is now against the live source, not a copy.

## The rubric — what's automatable, what isn't, stated before any score was produced

| Dimension | Automatability | Scored this round as |
|---|---|---|
| Creative quality | human/LLM-judge only | `llm_judge_this_agent` — explicit, reasoned, **not** a substitute for real human/owner review |
| Originality | human/LLM-judge only | `llm_judge_this_agent` |
| Animation quality | human/LLM-judge only | `llm_judge_this_agent` |
| Native editability | automatable (structural) | `static_check` — is the output a patch against a known Builder schema, or free-form code? |
| Functionality | partially automatable | `static_check` (schema/parse validity only — no real browser render this round) |
| Accessibility | partially automatable | `static_check` (reduced-motion fallback / aria-label presence only — no axe-core/WCAG pass) |
| Responsiveness | partially automatable | `not_scored_this_round` — needs a real multi-viewport render, not attempted |
| Performance | partially automatable | `not_scored_this_round` — needs Lighthouse/paint-timing against a real render target |
| Generation cost | automatable **in principle** | `not_scored_this_round` — this round's real runs were produced directly by this agent, not via a billed Kebu-gateway API call, so there is no real token/cost number; this is the dimension most ready to become real the moment a live gateway call (Claude or Astra) exists |
| Reliability | automatable **in principle** | `not_scored_this_round` — needs N repeated trials; each brief ran once per mode this round |

No `not_scored_this_round` dimension was ever assigned a guessed number — `score: null` with a stated reason, mechanically enforced by `tests/quality-lab/structural-findings.test.ts`'s own assertion.

## Real findings — Brief 1: restaurant hero

| | `claude_independent` | `claude_through_kebu` |
|---|---|---|
| Entrance | custom `cubic-bezier(0.19, 1.65, 0.3, 0.98)` clip-path wipe + settle | `motion` capability: `preset:"rise"`, `easing:"ease-out"` |
| Background drift | hand-written clamped scroll listener (max 18px) | `parallax` capability: `yDistancePx:18`, `reducedMotion:"static"` |
| Paint treatment | radial-gradient warm mask + saturation/contrast filter | *(none — no equivalent)* |
| `creative_quality` (LLM-judge) | 4/5 | 3/5 |
| `native_editability` | 0/5 (raw code, no Builder relationship) | 5/5 (exactly what the real Builder parallax/motion inspectors already edit) |

**The concrete constraint, named precisely, not vaguely:** of the three real creative techniques the independent run used, exactly **one is lossless** through D32 (the clamped parallax drift — `parallaxEditPatchSchema.yDistancePx`/`ySpeed` genuinely represent "a small clamped drift," and `reducedMotion:"static"` is the same real behavior as the hand-written media query, arguably *more* reliably correct since it's schema-enforced rather than hand-authored CSS someone could forget); **one is degraded** (the entrance easing — `motionEditPatchSchema.easing` is a closed 5-value enum with no overshoot curve; `"ease-out"` is the nearest available but is a measurably flatter deceleration, a real and visible quality loss, not a rounding error); and **one has no equivalent at all** (the paint/filter treatment — no D32 capability exposes an element's mask/filter pipeline; this isn't a narrower version of a control, it's a currently-unmodeled axis of the element entirely).

## Real findings — Brief 2: kinetic label hero (the sharper finding)

The attempted through-Kebu run searched all 12 real registered capabilities for any field that animates individual characters/words within one text element with independent per-item timing. **None exists.** `motion` applies one preset/duration/delay/easing to the whole element; `rich_text` only ever formats a verbatim substring (bold/italic/underline), never timing; `canvas` patches a single static layer; `timeline` is the one capability with multiple independently-timed items, but it's scoped to a Studio *clip's* own properties, not to characters inside a text node. There is no "split this text into N sub-elements" primitive anywhere in the registry, for Yandé or for a human.

The best available fallback — a single `motion` preset (`"zoom"`) applied to the whole heading — is reported, in the run's own artifact, as **a structurally different effect, not a smaller version of the one asked for**, and is scored `creative_quality: 1/5` precisely because it doesn't address the brief's defining ask at all, despite scoring `native_editability: 5/5` (it's perfectly editable — it's just the wrong deliverable). This pairing is itself a finding: **a high editability score on the wrong effect must never be read as "the brief was satisfied, just through a safer path."**

**Does Kebu's real architecture measurably constrain output quality vs. Claude working freely? Yes, and here is specifically how, not vaguely:**

1. **D32's tools can tune an existing element's settings; they cannot author a new paint/filter treatment, a custom easing curve outside five fixed enum values, or a composed multi-technique entrance (e.g. clip-path + translate together).** This is a *value-patch ceiling*, inherent to every capability built on `applyPatch`'s "merge and revalidate against the full native schema" contract — the schema has to already contain the field.
2. **D32's tools operate on one element at a time; none can address multiple independently-timed sub-items inside one text node.** This is a *granularity ceiling*, separate from the first — even a capability with a rich patch schema (`motion`) cannot reach inside the element it's attached to.
3. Neither ceiling is a bug or an oversight in the registered tools themselves — `motion-edit.ts`'s own authors explicitly and correctly chose not to half-support kinetic typography rather than ship a silently-inert field. **The constraint is architectural (the registry's whole shape is "patch one element's settings"), not a missing enum value that a quick follow-up would close.**

## Astra's mocked slots — what is and is not claimed

`lib/quality-lab/runs/astra-mock-fixtures.ts` holds the two mocked Astra run artifacts. Every one is `mocked: true`, has `artifactPath: "MOCKED — ..."`, and is never scored (no entry exists in `lib/quality-lab/scores.ts` for any Astra mode). The mocks are not arbitrary: `astra_independent`'s mock cites `docs/KEBU_ASTRA_AND_CREATIVE_TECH_RESEARCH_2026-12-29.md` §1.1/§1.9/§1.12 directly, as a falsifiable prediction ("a real Astra run would most plausibly also be a self-contained code artifact") for whoever runs the real comparison once a credential is authorized. `astra_through_kebu`'s mock goes further: it records that this mode is **architecturally unresolved, not just unexecuted** — every verified Astra creative output is editable *because it's source code*, never a structured document object, so "Astra expressed as D32 patches" has no demonstrated translation path to even attempt yet, independent of the credential question. `coordinated_multi_model` was not attempted for the same reason, one level up.

## What this lab deliberately did not do this round

- No real browser render of any artifact (responsiveness/performance/full accessibility are `not_scored_this_round`, not guessed).
- No live API call of any kind (generation cost is `not_scored_this_round` for every mode, Claude included — this agent produced the real runs directly, not via a billed gateway call).
- No repeated-trial reliability measurement (one trial per brief per mode).
- No third or later brief — two was judged sufficient to surface both a "degraded" and a "categorically absent" finding without over-spending this round's budget on more of the same shape of result.

## Where this should go next

The single highest-value next step, cheap and credential-independent: wire `claude_through_kebu`'s runs through the real `lib/yande/gateway.ts`/`suggestYandeCreativeEdit` call path for real (a live Claude-via-Kebu-gateway call, with real token/cost accounting), closing the `generation_cost`/`reliability` gaps for at least one side of the comparison before any OpenAI credential exists. The second: a real Playwright render pass of the four HTML/JSON artifacts already in `lib/quality-lab/runs/`, closing `responsiveness`/`performance`/full `accessibility` the same way `lib/generation/engine.ts`'s own render→inspect loop already does elsewhere in the codebase — reusing that mechanism, not building a second one.
