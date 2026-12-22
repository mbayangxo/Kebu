import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeAuthNextPath } from "@/lib/auth/safe-next";

export const dynamic = "force-dynamic";

/** Completes email confirmation, magic link, or password-recovery from Supabase. */
export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = safeAuthNextPath(searchParams.get("next"));
  const isPasswordReset = next === "/reset-password" || next.startsWith("/reset-password?");

  if (!code) {
    if (isPasswordReset) {
      const issue = searchParams.get("error_code") === "otp_expired" ? "link_expired" : "missing_code";
      return NextResponse.redirect(`${origin}/forgot-password?error=${issue}`);
    }
    return NextResponse.redirect(`${origin}/login?error=missing_code`);
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    if (isPasswordReset) {
      const issue = error.code === "pkce_code_verifier_not_found" ? "browser_mismatch"
        : error.code === "flow_state_expired" || error.code === "otp_expired" ? "link_expired"
        : "exchange_failed";
      return NextResponse.redirect(`${origin}/forgot-password?error=${issue}`);
    }
    const login = new URL("/login", origin);
    login.searchParams.set("error", "confirm_failed");
    return NextResponse.redirect(login);
  }

  return NextResponse.redirect(`${origin}${next}`);
}
