"use client";

import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * Shared sign-out behavior for every real sign-out control in the app
 * (the primary app shell's account surface, the marketing nav, etc.).
 * Keeping the Supabase call, navigation and error handling in one place
 * means every control behaves identically and stays correct together.
 *
 * Navigates with a real, full browser navigation (not router.push +
 * router.refresh). A client-side push away from an auth-gated page whose
 * own effects are still mid-flight (e.g. Dashboard's sequential
 * /api/me/home -> /api/me/workspace -> ... load()) can lose a race: once
 * the session is cleared, that still-mounted page's own fetch legitimately
 * 401s and replaces the route with its own "/login?next=..." redirect,
 * which can win over the sign-out's intended destination. A full
 * navigation tears the old page down immediately, so no stale effect from
 * it can run afterwards.
 */
export function useKebuSignOut() {
  const supabase = useMemo(() => {
    try {
      return createClient();
    } catch {
      return null;
    }
  }, []);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function signOut() {
    if (!supabase || signingOut) return;
    setSigningOut(true);
    setError(null);
    try {
      const { error: signOutErr } = await supabase.auth.signOut();
      if (signOutErr) throw signOutErr;
      window.location.assign("/");
    } catch {
      setError("Could not sign out. Please retry.");
      setSigningOut(false);
    }
  }

  return { signOut, signingOut, error, available: supabase !== null };
}
