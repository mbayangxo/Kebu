import { z } from "zod";

/**
 * Seamless page transitions — a real, native, per-page setting (not a second animation engine):
 * the chosen kind and duration drive a declarative cross-document View Transition (the browser's
 * own native-navigation animation primitive) between this page and whichever page a visitor
 * navigates to or from. "none" (the default) is a true no-op: an unset/"none" page never emits
 * the opt-in `<meta name="view-transition">` tag, so ordinary instant navigation is unaffected.
 */
export const pageTransitionSchema = z.strictObject({
  version: z.literal(1),
  kind: z.enum(["none", "fade", "slide-left", "slide-right", "dissolve"]),
  durationMs: z.number().int().min(100).max(2000),
});

export type PageTransition = z.infer<typeof pageTransitionSchema>;

export const defaultPageTransition: PageTransition = { version: 1, kind: "none", durationMs: 400 };

/** The exact CSS this transition needs, scoped to the root cross-document view-transition
 * pseudo-elements. Returns "" for "none" so an unconfigured page emits nothing at all. */
export function pageTransitionCss(transition: PageTransition): string {
  if (transition.kind === "none") return "";
  const ms = transition.durationMs;
  const slideDistance = "48px";
  const frames: Record<Exclude<PageTransition["kind"], "none">, string> = {
    fade: `@keyframes kcd-page-out{to{opacity:0}}@keyframes kcd-page-in{from{opacity:0}}`,
    "slide-left": `@keyframes kcd-page-out{to{opacity:0;transform:translateX(-${slideDistance})}}@keyframes kcd-page-in{from{opacity:0;transform:translateX(${slideDistance})}}`,
    "slide-right": `@keyframes kcd-page-out{to{opacity:0;transform:translateX(${slideDistance})}}@keyframes kcd-page-in{from{opacity:0;transform:translateX(-${slideDistance})}}`,
    dissolve: `@keyframes kcd-page-out{to{opacity:0;filter:blur(8px)}}@keyframes kcd-page-in{from{opacity:0;filter:blur(8px)}}`,
  };
  return `${frames[transition.kind]}::view-transition-old(root){animation:${ms}ms ease-in both kcd-page-out}::view-transition-new(root){animation:${ms}ms ease-out both kcd-page-in}`;
}
