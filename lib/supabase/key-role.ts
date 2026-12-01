/**
 * Classify a Supabase key's role without logging or returning the key.
 * Supabase now issues two formats: the legacy JWT anon/service_role key
 * (decoded below) and the newer prefixed key (`sb_publishable_...` /
 * `sb_secret_...`), which is opaque, not a JWT, and carries its role in
 * its prefix instead of a payload claim.
 */
export function supabaseKeyRole(key: string | undefined): "anon" | "service_role" | "missing" | "invalid" {
  if (!key || key === "placeholder") return "missing";
  if (key.startsWith("sb_publishable_")) return "anon";
  if (key.startsWith("sb_secret_")) return "service_role";
  const parts = key.split(".");
  if (parts.length < 2) return "invalid";
  try {
    const payload = JSON.parse(
      Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")
    ) as { role?: string };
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
      "The public anon key is wrong (service role key was used). In Vercel, set NEXT_PUBLIC_SUPABASE_ANON_KEY " +
      "to the anon public key from Supabase → Settings → API, then Redeploy with cache cleared."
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
