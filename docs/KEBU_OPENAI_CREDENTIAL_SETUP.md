# OpenAI credential setup for the Yandé gateway

**Status when this doc was written:** no `OPENAI_API_KEY` exists anywhere in this environment
(`env | grep -i OPENAI` returns nothing). `lib/yande/providers/openai.ts` is a documented,
mocked-contract-tested adapter — it has never made a real HTTP call. This doc only explains how to
configure the credential later; it does not contain one, and setting it up does not by itself make
anything "operational" (see `lib/yande/capabilities.ts`'s own status table and this branch's PR
description for what "operational" requires: a real key *and* at least one genuine, reviewed,
non-mocked call).

## What to set

| Variable | Required | Purpose |
|---|---|---|
| `OPENAI_API_KEY` | Yes | Bearer credential for every OpenAI Responses API request. Read once per call by `lib/yande/providers/openai.ts`'s `headers()`/`openAiConfigured()` — never cached into a module-level client the way a naive implementation might, so rotating the key takes effect on the very next request with no restart required. |
| `OPENAI_BASE_URL` | No | Overrides the default `https://api.openai.com/v1` base, read by `lib/yande/providers/openai.ts`'s `baseUrl()`. Leave unset for the real OpenAI API. Exists only for the same reason `ANTHROPIC_BASE_URL` already exists in `lib/yande/gateway.ts` — a compatible proxy/mock endpoint during testing, never a production default. |

This mirrors the existing `ANTHROPIC_API_KEY` / `ANTHROPIC_BASE_URL` convention this codebase
already uses (`lib/yande/providers/anthropic.ts`), so one person reading one of the two adapters
already knows the other's shape.

## Where it is read

Exactly two functions in `lib/yande/providers/openai.ts` touch `process.env.OPENAI_API_KEY`:
`openAiConfigured()` (a boolean check, used to fail honestly before attempting any network call —
the same pattern as `yandeConfigured()` in `lib/yande/gateway.ts`) and `headers()` (builds the
`Authorization: Bearer <key>` header for the actual request). Nothing else in this codebase reads
that variable today, because this provider is not yet registered in `lib/yande/router.ts`.

## How to configure it

1. **Never commit it.** Set it as a deployment-platform environment variable (e.g. the hosting
   provider's project/environment secrets UI) or in a local, git-ignored `.env.local` for a
   developer's own machine — the same place `ANTHROPIC_API_KEY` already lives for this project.
   Confirm `.env*` is in `.gitignore` before adding anything to such a file (it already is for
   this project's existing `.env.local` convention; re-check if you're setting up a new
   environment).
2. **Never put it in a prompt, a commit message, a PR description, a log line, or a screenshot.**
   If you ever paste a real key into a chat, terminal transcript, or ticket by mistake, rotate it
   immediately in the OpenAI dashboard — treat the paste as a leak, not a typo to fix in place.
3. **Never log it.** `lib/yande/providers/openai.ts`'s error paths intentionally only surface the
   HTTP status code and the response body text (truncated to 500 characters) — never the request
   headers, which is where the key lives. Keep that property if you touch those error paths: log
   the response, never the request's `Authorization` header.
4. **Scope it minimally.** Create a key with the narrowest OpenAI project/organization scope that
   can call the Responses API for the models Kebu actually needs (`gpt-6.3-astra`, `gpt-6.2-sol` —
   see `lib/yande/providers/openai-capabilities.ts`), not an org-wide admin key.
5. **Before registering the provider for real traffic** (adding `openAiProvider` to
   `lib/yande/router.ts`'s `REGISTERED_PROVIDERS` and flipping any capability in
   `lib/yande/capabilities.ts` from `"missing"` to `"functional"`): set the key in a non-production
   environment first, run the existing mocked-contract suite (`tests/yande/providers/openai.test.ts`)
   to confirm nothing regressed, then make one real, manually-reviewed call and inspect the real
   response shape against `lib/yande/providers/openai.ts`'s assumptions before trusting it for any
   user-facing feature. Record that real call's evidence (not just "tests pass") in
   `docs/KEBU_DEFERRED_ITEMS_LEDGER.md` the same way this branch's own D-numbered entry does for
   the mocked-contract work.

## What NOT to do

- Do not add a fallback that silently uses a different provider's key, or a hardcoded/test key, if
  `OPENAI_API_KEY` is missing — `openAiConfigured()` must keep failing honestly, exactly like
  `yandeConfigured()` does for Anthropic today.
- Do not widen this to other OpenAI endpoints (e.g. the legacy Chat Completions API, the standalone
  `/v1/images/generations` endpoint) without the same documentation-first, mocked-contract-tested,
  then live-verified sequence this adapter followed — see this branch's PR description for the
  sources behind every request shape in `lib/yande/providers/openai.ts`.
- Do not register this provider in `lib/yande/router.ts` or flip a capability's status in
  `lib/yande/capabilities.ts` to `"functional"` on the strength of this doc or the mocked-contract
  tests alone. Both require a real key and a real, reviewed call — see the status note at the top
  of this doc and the module comment at the top of `lib/yande/providers/openai.ts`.
