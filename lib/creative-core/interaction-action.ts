import { z } from "zod";
import type { KcdNode } from "./model";

/**
 * A visual interaction / conditional-action editor (item 6), generalized: any of the five native
 * primitives can react to a click by doing something to another element on the page — not only
 * the one hardcoded maylecor scene-tracks section (`lib/create/scene-tracks.ts`'s click/hover
 * `trigger`), which stays untouched and keeps its own, more elaborate conditional-branching
 * model for that one scene. This is the first, narrower generalization: a single trigger
 * (click) and a single action per element, no `requires`/branching yet — named here as the
 * honest remaining gap rather than attempted under this session's remaining time, same
 * discipline as kinetic typography's "plain text only" first slice.
 *
 * Same safe-URL rule "open" actions already follow elsewhere in this codebase (scene-tracks'
 * own `safeDestination`): only https://, a site-relative path, or a hash fragment.
 */
const safeDestination = /^(?:https:\/\/|\/(?!\/)|#)[^\s\\]*$/i;

export const interactionActionSchema = z.strictObject({
  version: z.literal(1),
  trigger: z.enum(["click"]),
  action: z.enum(["toggle-visibility", "scroll-to", "open-url"]),
  /** Required for toggle-visibility / scroll-to — another node's id on the same page. */
  targetNodeId: z.string().optional(),
  /** Required for open-url. */
  url: z.string().max(500).optional(),
  /** open-url only: open in a new tab instead of navigating away. */
  newTab: z.boolean().optional(),
}).superRefine((value, ctx) => {
  if ((value.action === "toggle-visibility" || value.action === "scroll-to") && !value.targetNodeId) {
    ctx.addIssue({ code: "custom", message: "Choose which element this affects.", path: ["targetNodeId"] });
  }
  if (value.action === "open-url") {
    if (!value.url) ctx.addIssue({ code: "custom", message: "Enter a destination.", path: ["url"] });
    else if (!safeDestination.test(value.url)) ctx.addIssue({ code: "custom", message: "Invalid destination.", path: ["url"] });
  }
});

export type InteractionAction = z.infer<typeof interactionActionSchema>;

export function validateInteractionAction(node: KcdNode): { ok: true } | { ok: false; error: string } {
  if (node.interactionAction === undefined) return { ok: true };
  return interactionActionSchema.safeParse(node.interactionAction).success ? { ok: true } : { ok: false, error: "Invalid interaction action: choose a supported trigger, action and target." };
}
