import type { CreativeBrief } from "./types";

/**
 * The identical creative briefs every run mode receives — unchanged across modes, per the
 * directive's "use identical creative briefs" requirement. Two briefs this round, chosen to
 * stress two different real D32 capability shapes: BRIEF_1 mostly exercises value-patch
 * capabilities already well covered (parallax, motion); BRIEF_2 deliberately targets kinetic
 * typography, which lib/yande/motion-edit.ts's own doc comment names as explicitly NOT yet
 * wired into D32 at all — chosen BECAUSE it was already flagged as a gap, not discovered by
 * accident, so the comparison has at least one brief where the structural answer is "Kebu
 * cannot do this through any D32 tool today," not just "Kebu does a narrower version."
 */
export const QUALITY_LAB_BRIEFS: CreativeBrief[] = [
  {
    id: "brief-1-restaurant-hero",
    title: "Restaurant hero section",
    prompt:
      "Design a hero section for an upscale Dakar seafood restaurant's homepage. It should feel warm and appetite-forming, use a full-bleed photo of a plated dish, reveal the headline with a confident, premium-feeling entrance animation, and let the background photo drift gently as the visitor scrolls (a subtle parallax, not a distracting one). Assume a real photo and real restaurant name are already supplied as content — focus on the motion/visual-treatment design, not on inventing placeholder content.",
    successSignals: [
      "The headline entrance reads as deliberately premium (a specific, controlled easing/timing choice), not a generic fade.",
      "The parallax drift is subtle — barely noticeable as motion rather than as a displaced layer.",
      "The whole thing still renders correctly and calmly for a visitor with reduced-motion preferences.",
    ],
  },
  {
    id: "brief-2-kinetic-label",
    title: "Music label landing hero — kinetic typography",
    prompt:
      "Design the hero of a music label's landing page. The label's name should be the dominant visual element, revealed with bold, cinematic kinetic typography — individual words or letters animating in with their own offset timing (a stagger), not the whole headline appearing as one block. The feeling should be confident and a little theatrical, like a record label's own ident.",
    successSignals: [
      "Individual words/letters have their OWN offset entrance timing (a real stagger), not a single shared animation applied to the whole heading.",
      "The timing and easing feel deliberately 'produced' (varied, not every letter on the identical curve).",
      "The result stays a real, inspectable piece of the page (not a flattened video/image) wherever the run mode is capable of that at all.",
    ],
  },
];
