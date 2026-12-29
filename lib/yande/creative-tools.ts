import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { yandeStructured } from "./gateway";

/**
 * The shared, permission-aware creative-tool interface (ledger row D32 /
 * queue item #15 — docs/KEBU_YANDE_CREATIVE_TOOL_ACCESS_AUDIT.md). Every
 * native capability Yandé can conversationally touch registers ONE small
 * descriptor here instead of a whole hand-rolled API route: the route
 * boilerplate (auth, rate-limit, Yandé-configured check, prompt-building,
 * the structured-output call, merge-and-revalidate, error handling) is
 * written once, in `suggestYandeCreativeEdit` below, not copy-pasted per
 * capability.
 *
 * `applyPatch` is **required**, not optional: every registered capability
 * must merge Yandé's proposed patch into the real current state and
 * re-validate the WHOLE result against its own real native schema before
 * any caller ever sees it — reject, never clamp, an invalid merge. This
 * closes a real asymmetry found auditing the first two capabilities wired
 * through this interface: `lib/yande/parallax-edit.ts` already had this
 * full-object revalidation step; `lib/yande/canvas-edit.ts` did not (it
 * returned the model's raw, only-per-field-validated patch for the client
 * to apply directly). Requiring `applyPatch` on every tool, not leaving it
 * an optional per-capability choice, is how this interface actually
 * prevents that asymmetry recurring for a future capability rather than
 * only fixing this one instance of it.
 */
export type YandeCreativeEditResult<TState> = { ok: true; state: TState } | { ok: false; error: string };

export interface YandeCreativeTool<TState, TPatch extends z.ZodType> {
  /** A short, stable identifier. Also becomes the recorded AI-usage `feature` tag (`"<capability>_edit_suggestion"`), so usage accounting stays attributable per capability without each route inventing its own tag. */
  capability: string;
  /** The bounded patch Yandé may propose for this capability — never broader than what the capability's own real native schema would ever accept. */
  patchSchema: TPatch;
  /** Builds the system prompt from the thing's own real current state and the plain-language instruction. Must describe only fields `patchSchema` actually allows. */
  buildPrompt(state: TState, instruction: string): string;
  /** Merges a proposed patch into the current state and re-validates the WHOLE result against the capability's real native schema. Reject (return `{ok:false}`), never clamp, an invalid merge. */
  applyPatch(state: TState, patch: z.output<TPatch>): YandeCreativeEditResult<TState>;
  /** Default token budget for this capability's suggestions; a small bounded patch never needs much. */
  maxTokens?: number;
  /**
   * Resource-scoped authorization — the extension point this interface's own original audit
   * (docs/KEBU_YANDE_CREATIVE_TOOL_ACCESS_AUDIT.md) named and left undesigned, since neither of
   * the first two capabilities wired through it (parallax, canvas) touches a specific
   * project/board/design row: both are stateless, client-sends-current-state routes, so there
   * was nothing real to check access against. Declare this when a capability's real state
   * instead lives in a specific row owned/scoped by the caller (read server-side, written back
   * server-side) — `suggestYandeCreativeEdit` calls it, when present, BEFORE building any
   * prompt or touching the capability's state at all, and refuses outright on `{ok:false}` —
   * never proceeds, never silently skips the check because a caller forgot to pass the context
   * it needs (see the `resourceId`/`supabase` requirement below). Omit entirely for a
   * genuinely stateless capability; omitting it is a real, honest choice, not a smaller version
   * of this one.
   *
   * `resourceId` is deliberately generic, not `projectId`: the first capability to need this
   * (3D's `immersive_space`) is project-scoped, but a later one (Creative Director's board)
   * is scoped by board id instead — same mechanism, a different kind of row. Each
   * `authorize` implementation interprets `resourceId` as whatever its own capability's real
   * state is actually keyed by, and documents which.
   */
  authorize?(ctx: { supabase: SupabaseClient; userId: string; resourceId: string }): Promise<{ ok: true } | { ok: false; error: string }>;
}

// A heterogeneous registry necessarily erases each entry's own TState/TPatch
// at the type level; getYandeCreativeTool's generic parameter puts that
// knowledge back at the one call site that already knows which capability
// it's asking for — the same pattern a typed event-emitter registry uses.
const registry = new Map<string, YandeCreativeTool<unknown, z.ZodType>>();

/** Registers a capability's Yandé tool once. Throws on a duplicate registration — a real, caught-at-startup bug (two modules claiming the same capability name), never a silent overwrite. */
export function registerYandeCreativeTool<TState, TPatch extends z.ZodType>(tool: YandeCreativeTool<TState, TPatch>): YandeCreativeTool<TState, TPatch> {
  if (registry.has(tool.capability)) throw new Error(`A Yandé creative tool is already registered for "${tool.capability}".`);
  registry.set(tool.capability, tool as YandeCreativeTool<unknown, z.ZodType>);
  return tool;
}

/** Clears the registry — test-only, so each test file starts from a clean slate instead of accumulating every other test file's registrations in the same process. */
export function __resetYandeCreativeToolsForTests() { registry.clear(); }

/**
 * The Permanent AI Capability Parity Gate's own machine-checkable
 * inventory: every native capability Yandé can currently touch through
 * this shared interface, for a test — or a future audit script — to
 * enumerate directly, rather than hunting through API routes by hand to
 * find out what's actually wired up.
 */
export function listYandeCreativeTools(): string[] { return [...registry.keys()].sort(); }

export function getYandeCreativeTool<TState = unknown, TPatch extends z.ZodType = z.ZodType>(capability: string): YandeCreativeTool<TState, TPatch> | undefined {
  return registry.get(capability) as YandeCreativeTool<TState, TPatch> | undefined;
}

/**
 * The one shared mechanism every native-capability "ask Yandé to suggest a
 * change" route calls through: look up the registered tool, build its
 * prompt from the real current state, get back a schema-forced patch, then
 * merge and re-validate it through the tool's own `applyPatch` — callers
 * receive either the new, fully-validated state or a specific reason the
 * suggestion could not be applied, never a raw unmerged patch. Throws when
 * the capability isn't registered (a real configuration bug to surface,
 * not a silent no-op) or when the underlying provider call fails
 * (`yandeStructured`'s own error) — callers keep their existing
 * try/catch-to-502 shape unchanged for that case; an invalid *merge* is
 * returned as `{ok:false}`, not thrown, since it is a normal, expected
 * outcome of an AI suggestion, not a transport failure.
 */
export async function suggestYandeCreativeEdit<TState, TPatch extends z.ZodType>(opts: {
  capability: string;
  userId: string | null;
  state: TState;
  instruction: string;
  /** Required when the registered tool declares `authorize` — see that field's doc on YandeCreativeTool. */
  resourceId?: string;
  supabase?: SupabaseClient;
}): Promise<YandeCreativeEditResult<TState>> {
  const tool = getYandeCreativeTool<TState, TPatch>(opts.capability);
  if (!tool) throw new Error(`No Yandé creative tool is registered for "${opts.capability}".`);
  if (tool.authorize) {
    // A tool that declared authorize() but was called without what it needs to run is a real
    // configuration bug in the CALLER (a route that forgot to pass resourceId/supabase for a
    // resource-scoped capability) — fail loudly, never silently skip the check it exists for.
    if (!opts.resourceId || !opts.supabase || !opts.userId) {
      throw new Error(
        `Yandé creative tool "${opts.capability}" requires authorize() but was called without resourceId/supabase/userId.`,
      );
    }
    const authResult = await tool.authorize({ supabase: opts.supabase, userId: opts.userId, resourceId: opts.resourceId });
    if (!authResult.ok) return { ok: false, error: authResult.error };
  }
  const systemPrompt = tool.buildPrompt(opts.state, opts.instruction);
  const { output } = await yandeStructured({
    feature: `${tool.capability}_edit_suggestion`,
    userId: opts.userId,
    systemPrompt,
    schema: tool.patchSchema,
    data: { instruction: opts.instruction, state: opts.state },
    maxTokens: tool.maxTokens ?? 300,
  });
  return tool.applyPatch(opts.state, output);
}
