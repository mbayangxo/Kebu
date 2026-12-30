import { z } from "zod";
import { experienceDnaSchema, type ExperienceDna } from "@/lib/create/experience-dna";

/**
 * Yandé conversational editing for a site's "Experience DNA" planning brief — read before
 * designing anything: `lib/create/experience-dna.ts`'s real `experienceDnaSchema`,
 * `app/components/create/kcd/experience-dna-controls.tsx`'s real `ExperienceDnaControls`, and
 * the real owner-only authorization/concurrency path in `lib/create/experience-dna-access.ts`
 * and `app/api/projects/[id]/experience-dna/route.ts`.
 *
 * The real architecture here is draft-then-explicit-save, not edit-then-immediately-persist:
 * `ExperienceDnaControls` holds the brief in local `draft` state; every manual field edit calls
 * the SAME `change(next)` function, and nothing reaches the server until the person clicks
 * "Save site direction" — a SEPARATE action that performs the real, already-fully-authorized,
 * already-optimistic-concurrency-checked `PUT` (via the `save_project_experience_dna` RPC,
 * which hard-codes `owner_id = auth.uid()` in SQL, independent of any application-layer check).
 * This capability is built to fit that exact shape: it only ever proposes a patch to the
 * in-memory draft, through the exact same `change()` path a manual edit already uses — it never
 * reads or writes the server's real `project_experience_dna` row itself, and so needs no new
 * `authorize` hook or persisting route: the existing "Save site direction" button is the one and
 * only real write path, completely unchanged, with its own real authorization and concurrency
 * intact. The same risk class as `parallax`/`motion`/`rich_text` — stateless, client-held.
 *
 * Field-by-field risk triage, bounded deliberately:
 * - `goal`/`audience`/`visitorAction`/`experience` — pure free-text describing INTENT, bounded
 *   by length, no external reference, no structural identity. Safe to patch directly, the same
 *   risk class as Creative Director's `concept`/`annotation` free text.
 * - `references[]` (`url`/`label`/`observations`) — excluded ENTIRELY this slice. `url` is a
 *   real external address Yandé has no way to verify ("URLs are source labels, not proof of
 *   retrieval; observations are explicitly owner-authored" — the native module's own comment);
 *   fabricating or guessing one would be exactly the class of claim TAAR's `reference`/`asset`
 *   licensing fields stay human-only for. Editing just `label`/`observations` of an existing
 *   reference without touching its `url` was considered and left out too — not evaluated as
 *   unsafe, simply narrowing this first slice to the lowest-complexity real win.
 * - `pages[].slug` — a structural identity with real constraints (URL-safe format, a literal
 *   "home" page required, uniqueness across the array) — excluded, the same reasoning that
 *   excluded 3D's object `id`/geometric-placement fields and Creative Director's `targetItemId`
 *   format: an identity field, not free-text content.
 * - `pages[].title`/`pages[].purpose` of an EXISTING page — allowed, referenced by its real
 *   current `slug` (never invented), the exact "re-skin an existing real thing by its real
 *   reference, reject a hallucinated one" pattern already proven for 3D's object re-skinning and
 *   Creative Director's `annotation.targetItemId`.
 * - Adding, removing or reordering a page — excluded this slice, the same "creation/structural
 *   change is a bigger decision than a content patch" discipline Creative Director's own first
 *   slice applied to every item kind beyond `concept`.
 */
export const experienceDnaEditPatchSchema = z.object({
  goal: z.string().trim().min(1).max(1500).optional(),
  audience: z.string().trim().min(1).max(1500).optional(),
  visitorAction: z.string().trim().min(1).max(500).optional(),
  experience: z.string().trim().max(1500).optional(),
  pages: z.array(z.object({
    slug: z.string().trim().min(1).max(60),
    title: z.string().trim().min(1).max(120).optional(),
    purpose: z.string().trim().min(1).max(1000).optional(),
  })).max(20).optional(),
});
export type ExperienceDnaEditPatch = z.infer<typeof experienceDnaEditPatchSchema>;

export function buildExperienceDnaEditSystemPrompt(state: ExperienceDna, instruction: string): string {
  return [
    "You translate one plain-language instruction into a small, bounded patch for a Kebu Builder site's \"Experience DNA\" planning brief.",
    "Change ONLY what the instruction actually asks for — never add a field the instruction didn't mention, even if it looks reasonable.",
    "You may only set: goal, audience, visitorAction, experience (free text, each within its own real length bound) — and, for an EXISTING page only, its title and/or purpose.",
    "To edit a page, reference it by the EXACT real slug listed below — never invent one, never add a new page, never remove or reorder one, never set a slug yourself.",
    "You cannot touch references (reference URLs are real source addresses you cannot verify and must never guess or invent).",
    "If you genuinely cannot tell what the instruction wants changed, return an empty patch rather than guessing.",
    "",
    `Current real brief: ${JSON.stringify({ goal: state.goal, audience: state.audience, visitorAction: state.visitorAction, experience: state.experience })}`,
    `This site's real existing pages, by their real slug: ${JSON.stringify(state.pages.map((p) => ({ slug: p.slug, title: p.title, purpose: p.purpose })))}`,
    "",
    `Instruction: "${instruction}"`,
  ].join("\n");
}

/** Merge a conversational patch into the real current draft and re-validate it with the exact
 * same `experienceDnaSchema` the Save button's own real validation already enforces — never
 * clamp, reject outright on an invalid result. Mirrors lib/yande/parallax-edit.ts's shape. */
export function applyExperienceDnaEditPatch(state: ExperienceDna, patch: ExperienceDnaEditPatch): { ok: true; dna: ExperienceDna } | { ok: false; error: string } {
  const next: ExperienceDna = {
    ...state,
    goal: patch.goal ?? state.goal,
    audience: patch.audience ?? state.audience,
    visitorAction: patch.visitorAction ?? state.visitorAction,
    experience: patch.experience ?? state.experience,
  };
  if (patch.pages?.length) {
    const nextPages = [...state.pages];
    for (const edit of patch.pages) {
      const index = nextPages.findIndex((page) => page.slug === edit.slug);
      if (index === -1) {
        return { ok: false, error: `Yandé tried to edit a page ("${edit.slug}") that doesn't exist in this site's real plan.` };
      }
      nextPages[index] = { ...nextPages[index], title: edit.title ?? nextPages[index].title, purpose: edit.purpose ?? nextPages[index].purpose };
    }
    next.pages = nextPages;
  }
  const parsed = experienceDnaSchema.safeParse(next);
  if (!parsed.success) return { ok: false, error: "That change would make this site direction invalid." };
  return { ok: true, dna: parsed.data };
}
