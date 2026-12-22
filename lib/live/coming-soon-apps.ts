/**
 * Founder-dictated future ideas that are intentionally **not** built yet.
 *
 * These are honest "coming soon" placeholder listings for the KEBU App
 * Store — not real apps. There is no backend, no account creation, no
 * data persistence and nothing to "add" or "remove" for any of them. They
 * exist purely so people can see the idea and know KEBU is working toward
 * it, per the founder's explicit instruction: "this should all be in the
 * marketplace, where people choose if they want to activate these things.
 * It's not created. Their accounts are not created and it's just there."
 *
 * Do NOT wire these up to `kebu_builtin_app_installs` or any other table.
 * Do NOT give them an "Add"/"Install" action. Do NOT invent interest
 * counts, waitlist numbers or testimonials — none of that data exists.
 *
 * If one of these is ever actually built, it moves out of this list and
 * into the real `apps` catalog in `app/app-store/page.tsx`, with its own
 * schema, access gate (following the `*Enabled()` pattern in
 * `lib/live/app-access.ts`) and tests — not a flag flip on this file.
 */

export type ComingSoonAppKey =
  | "african-museum"
  | "language-learning"
  | "social-live";

export type ComingSoonApp = {
  key: ComingSoonAppKey;
  title: string;
  tagline: string;
  info: string;
};

export const comingSoonApps: readonly ComingSoonApp[] = [
  {
    key: "african-museum",
    title: "Interactive African Museum",
    tagline: "African culture, empires and languages — not built yet",
    info: "An interactive museum exploring African culture, the continent's historic empires, and its languages. This is a plan, not a product: there is nothing to open, no exhibits exist, and no account or data is created for it.",
  },
  {
    key: "language-learning",
    title: "African Language Learning",
    tagline: "AI-assisted lessons, paid speakers and live teachers — not built yet",
    info: "The idea: AI-assisted lessons in African languages, African speakers who log in to help train the AI and get paid monthly for it, and video practice with real teachers. None of this exists today — no lessons, no speaker payouts, no video chat, and no accounts are created.",
  },
  {
    key: "social-live",
    title: "African Social & Live",
    tagline: "Profiles, live video and following — KEBU's own social idea, not built yet",
    info: "KEBU's own African social platform: meet and video chat, join live streams, run one or more KEBU profiles, post photos, build a following, and monetize your presence. This is a future idea only — no profiles, posts, streams or followers exist yet.",
  },
] as const;

/**
 * True while there is at least one coming-soon placeholder to show.
 * Mirrors the `*Enabled()` naming in `lib/live/app-access.ts` so callers
 * that gate the App Store's visibility on "is there anything to show
 * here" read the same way whether the thing is a real feature flag or
 * this static placeholder list.
 */
export function comingSoonAppsEnabled() {
  return comingSoonApps.length > 0;
}
