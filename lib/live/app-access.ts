import { createClient } from "@/lib/supabase/server";

export const appKeys = ["live-rooms", "friends", "liguey", "halat"] as const;
export type AppKey = (typeof appKeys)[number];
export const qaOrigin = "https://skqnxyaeimvbyrmdfzvk.supabase.co";

/**
 * True when the database this request is actually running against is one
 * where the hosted schema these builtin apps depend on has really been
 * migrated: the designated QA Supabase project, or a local/dev loopback
 * database (used by the local-fixture test harness and `next dev` against
 * a local Postgres). This is a genuine schema-readiness check, not a
 * synonym for "not production" — see the removed `VERCEL_ENV` check below.
 */
function isMigratedLiveOrigin(url?: string | null) {
  const origin = url?.replace(/\/$/, "") ?? "";
  return origin === qaOrigin || /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin);
}

/**
 * Live Rooms and Friends are real, built features. They used to also
 * require `process.env.VERCEL_ENV !== "production"`, which made them
 * impossible to ever turn on in a production deployment no matter what the
 * install/flag state said — even once the hosted migration was actually
 * applied there. That was a blanket deny standing in for the real
 * precondition: the hosted schema (`kebu_builtin_app_installs`,
 * `kebu_friends_profiles`, the `room_*` tables, …) has to actually exist in
 * whichever database the app is pointed at. `isMigratedLiveOrigin` checks
 * that directly, by pinning to the project it was actually migrated to
 * (QA) or a local/dev database. Today's real production Supabase project
 * is a different, unmigrated project, so this still — correctly — stays
 * off there; it does so because the schema genuinely isn't there yet, not
 * because of a hardcoded environment-name check that would keep blocking
 * it even after the migration ships.
 */
export function builtinsEnabled() {
  return (
    process.env.KEBU_PUBLIC_LIVE_QA === "true" &&
    isMigratedLiveOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL)
  );
}

export async function builtinAccount() {
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  return { db, user: user?.is_anonymous ? null : user };
}

export async function builtinAccess(key: AppKey) {
  const { db, user } = await builtinAccount();
  if (!user) return { db, user, installed: false, error: null };
  const { data, error } = await db
    .from("kebu_builtin_app_installs")
    .select("app_key")
    .eq("user_id", user.id)
    .eq("app_key", key)
    .maybeSingle();
  return { db, user, installed: Boolean(data), error };
}

/**
 * Separate rollout switch: installing Liguey never enables Live Rooms or
 * Friends. Same reasoning as `builtinsEnabled` above for dropping the
 * `VERCEL_ENV !== "production"` check: `isMigratedLiveOrigin` is the real
 * precondition (the Liguey schema — `worker_profiles`, `job_listings`,
 * `job_applications`, `liguey_interviews`, … — actually exists on this
 * database), and today's production database doesn't satisfy it.
 */
export function ligueyEnabled() {
  return (
    process.env.KEBU_LIGUEY_QA === "true" &&
    isMigratedLiveOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL)
  );
}

/**
 * Halat (formerly Palaver) can be added independently of Live Rooms and
 * Friends. Same reasoning as above: the pilot-site flag plus
 * `isMigratedLiveOrigin` is the real gate, not a blanket "never in
 * production" check.
 */
export function halatEnabled() {
  return Boolean(
    isMigratedLiveOrigin(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
    process.env.KEBU_HALAT_PILOT_SITE?.trim()
  );
}

export function builtinAppEnabled(key: AppKey) {
  return key === "halat" ? halatEnabled() : key === "liguey" ? ligueyEnabled() : builtinsEnabled();
}
