import "server-only";
import { z } from "zod";
import { yandeStructured } from "./gateway";

/**
 * The shared, permission-aware creative-tool interface (ledger row D32 /
 * queue item #15 — docs/KEBU_YANDE_CREATIVE_TOOL_ACCESS_AUDIT.md). Every
 * native capability Yandé can conversationally touch registers ONE small
 * descriptor here instead of a whole hand-rolled API route: the route
 * boilerplate (auth, rate-limit, Yandé-configured check, prompt-building,
 * the structured-output call, error handling) is written once, in
 * `suggestYandeCreativeEdit` below, not copy-pasted per capability.
 *
 * Deliberately narrow for this first slice: it unifies the "ask Yandé to
 * suggest a bounded patch for one already-selected thing" shape that
 * `lib/yande/parallax-edit.ts` and `lib/yande/canvas-edit.ts` already
 * proved real and safe, one capability each. It returns the model's own
 * schema-validated patch — the same contract both existing routes already
 * had — not a merged/re-validated full state; each capability's own
 * `applyXEditPatch`-shaped merge step (where one exists) stays exactly
 * where it already is. Generalizing *that* step too, and adding a
 * project-scoped `authorize` hook for capabilities that need one (neither
 * of this slice's two capabilities touches a specific project's row), are
 * both real, named next pieces — see
 * docs/KEBU_YANDE_CREATIVE_TOOL_ACCESS_AUDIT.md's own "next slices" section
 * — not silently folded into this one.
 */
export interface YandeCreativeTool<TState, TPatch extends z.ZodType> {
  /** A short, stable identifier. Also becomes the recorded AI-usage `feature` tag (`"<capability>_edit_suggestion"`), so usage accounting stays attributable per capability without each route inventing its own tag. */
  capability: string;
  /** The bounded patch Yandé may propose for this capability — never broader than what the capability's own real native schema would ever accept. */
  patchSchema: TPatch;
  /** Builds the system prompt from the thing's own real current state and the plain-language instruction. Must describe only fields `patchSchema` actually allows. */
  buildPrompt(state: TState, instruction: string): string;
  /** Default token budget for this capability's suggestions; a small bounded patch never needs much. */
  maxTokens?: number;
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
 * prompt from the real current state, and get back a schema-forced patch.
 * Throws when the capability isn't registered (a real configuration bug to
 * surface, not a silent no-op) or when the underlying provider call fails
 * (`yandeStructured`'s own error) — callers keep their existing
 * try/catch-to-502 shape unchanged.
 */
export async function suggestYandeCreativeEdit<TState, TPatch extends z.ZodType>(opts: {
  capability: string;
  userId: string | null;
  state: TState;
  instruction: string;
}): Promise<z.output<TPatch>> {
  const tool = getYandeCreativeTool<TState, TPatch>(opts.capability);
  if (!tool) throw new Error(`No Yandé creative tool is registered for "${opts.capability}".`);
  const systemPrompt = tool.buildPrompt(opts.state, opts.instruction);
  const { output } = await yandeStructured({
    feature: `${tool.capability}_edit_suggestion`,
    userId: opts.userId,
    systemPrompt,
    schema: tool.patchSchema,
    data: { instruction: opts.instruction, state: opts.state },
    maxTokens: tool.maxTokens ?? 300,
  });
  return output;
}
