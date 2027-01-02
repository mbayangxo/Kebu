# Kebu — Yandé provider architecture audit & live-AI acceptance suite

Recorded 2026-12-25, verbatim owner directive. This is a requirements document built on a **real, direct code audit performed before writing a word of it** — not an assumption. Cross-reference `docs/KEBU_COMPLETION_REGISTRY.md` for prior claims this corrects.

## 1. Real audit findings — read directly from `lib/yande/gateway.ts` (209 lines)

**The gateway is single-provider, single-model, text/structured-output only. It is NOT currently provider-independent in the sense this directive means.**

- Line 2: `import Anthropic from "@anthropic-ai/sdk"` — the only AI SDK imported anywhere in `lib/yande/`, `lib/studio/`, or `lib/create/` (confirmed by grep: zero matches for `openai`, `OpenAI`, `ollama`, `fal.ai`, `replicate`, `elevenlabs`, `stability` across all three directories).
- Line 20: `export const YANDE_MODEL = "claude-sonnet-5-5"` — one hardcoded model string. `opts.model` can override it per-call, but there is no routing logic anywhere that selects a *different provider or model family* based on task type (reasoning vs. coding vs. visual understanding vs. video analysis).
- **No image-generation, video-generation, or audio-generation integration exists anywhere in this codebase.** These are categorically different API shapes (diffusion/generation endpoints, not chat/structured-output) and nothing calls one.
- **No local-model support exists.**

**What the earlier "confirmed genuinely provider-independent" language (completion registry §F) actually meant, and did not mean:** it meant every Yandé *feature* (Build It For Me, parallax-edit, cursor-track-edit, the Studio generators, etc.) calls through this one shared gateway function rather than each rolling its own separate AI-calling code — a real, good property (one place to harden, rate-limit, and account for usage). It did **not** mean the gateway itself supports multiple providers or models. Restating this distinction explicitly here so it is not misread as answering this directive's actual question, which it does not.

## 2. What this directive requires, as real engineering work

1. **A real provider-abstraction layer** — Yandé's callers (Builder, Studio, Kebu Code, Creative Director) call one unified interface; a provider/model-routing layer underneath decides which real backend serves each call. Anthropic becomes one configured provider among others, not a hardwired import.
2. **Capability-based model routing** — reasoning, coding, visual understanding, video analysis, image generation, video generation, audio, and 3D are distinct capability classes; each may need a different underlying model or provider. The routing layer decides based on the capability the caller declares, not a single global model constant.
3. **Local model / alternative-provider support, where technically feasible** — without weakening creative quality, security, or native editability. This is explicitly conditional ("where technically feasible") — not every capability class will have a viable local or alternative-provider option, and that must be disclosed honestly per capability, not forced.
4. **One unified Yandé intelligence** across Builder, Studio, Code, and Creative Director — the routing/abstraction layer is shared infrastructure, not reimplemented per surface (this reuses, and does not replace, the existing discipline that every feature already goes through one gateway).
5. **Identify, per real integration:** which exist, which are functional (real, tested, reachable), which are simulated (mocked-provider-tested only, per §1's finding — this is everything today beyond the architecture itself), and which are missing entirely (image/video/audio/3D generation, local models, non-Anthropic providers — all missing today, confirmed above).

## 3. Live-AI acceptance suite — prepared now, executed once authorized

A **controlled** suite, ready to run the moment a real credential is authorized, never run speculatively or without explicit authorization:

- **Per-task cost estimates** — a real estimate (token/request-based) for each distinct Yandé-calling feature, before any live run, so the owner knows the real cost of authorizing it.
- **Usage attribution** — every live call attributable to the specific feature/task/session that made it (reusing the existing `recordInteraction` usage-accounting call already present in `gateway.ts`, not duplicating it).
- **Budget limits** — a hard ceiling the suite cannot exceed without a second, explicit authorization.
- **Bounded retries** — no unbounded retry loop against a paid API; a fixed, small retry count with backoff, then a clean failure.
- **Safeguards against uncontrolled consumption** — a kill-switch/circuit-breaker the owner can trip, and a dry-run mode that validates the suite's own structure without making any real call, so it can be inspected and approved before the first real cent is spent.

**No credits are purchased, no paid service is activated, and nothing is run against a live provider without the owner's explicit, separate authorization at that time.** Building this suite now is preparation, not execution.

## 3a. January 2, 2027 — one shared intelligence, provider-independent knowledge

YANDÉ is one shared intelligence system across the entire KEBU ecosystem. Extend this gateway and the existing intelligence architecture. Do not create a competing AI system per product.

Required architecture, recorded here so later work extends the current gateway rather than replacing it:

- Persistent authorized memory, Brand Brain, and project intelligence
- Knowledge retrieval and native tool access
- Feedback-driven learning, model evaluation, workflow intelligence, failure analysis, and continuous measurable improvement
- YANDÉ retains its own intelligence and authorized knowledge independently of any individual AI provider
- Learning respects consent, tenant isolation, privacy, security, evaluation and data-retention controls
- AI outputs are not automatically treated as verified knowledge

This section records the permanent requirement. It is not a claim that persistent memory, evaluation, or provider-independent knowledge storage is already complete.

## 4. Sequencing

This does not require an AI credential to build — the abstraction layer, routing logic, and acceptance-suite safeguards are all real engineering work doable today. Per the owner's own instruction, the absence of credentials must not block completing the underlying creative platform. Assigned to the next agent that frees up, without interrupting the four currently active tracks (three build agents + the flagship-site/Build-It-For-Me verification audit).
