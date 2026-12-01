/**
 * Browser-safe key role decode (no key logging). Mirrors
 * lib/supabase/key-role.ts's server-side classification — see that file's
 * comment for why both the legacy JWT and modern sb_publishable_/sb_secret_
 * key formats need handling here.
 */
export function supabaseKeyRole(key: string | undefined): "anon" | "service_role" | "missing" | "invalid" {
  if (!key || key === "placeholder") return "missing";
  if (key.startsWith("sb_publishable_")) return "anon";
  if (key.startsWith("sb_secret_")) return "service_role";
  const parts = key.split(".");
  if (parts.length < 2) return "invalid";
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const payload = JSON.parse(atob(base64)) as { role?: string };
    if (payload.role === "anon") return "anon";
    if (payload.role === "service_role") return "service_role";
    return "invalid";
  } catch {
    return "invalid";
  }
}

export function browserSupabaseMisconfigMessage(role: ReturnType<typeof supabaseKeyRole>): string | null {
  if (role === "service_role") {
    return (
      "Wrong key in Vercel: NEXT_PUBLIC_SUPABASE_ANON_KEY must be the anon public key (not service_role). " +
      "Fix it in Supabase → Settings → API, then Redeploy and clear build cache."
    );
  }
  if (role === "missing") {
    return "Supabase is not configured. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY in Vercel, then redeploy.";
  }
  if (role === "invalid") {
    return "Supabase anon key looks invalid. Copy the anon public key again from Supabase → Settings → API, then redeploy.";
  }
  return null;
}
