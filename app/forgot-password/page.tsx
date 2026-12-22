"use client";

export const dynamic = "force-dynamic";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { KebuMark } from "@/app/components/kebu-mark";
import { createClient } from "@/lib/supabase/client";
import { KEBU } from "@/lib/kebu-brand";
import { authCallbackUrl } from "@/lib/auth/email-confirm";

function ForgotPasswordForm() {
  const searchParams = useSearchParams();
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const supabase = createClient();
  const [code, setCode] = useState("");
  const [enterCode, setEnterCode] = useState(false);
  const issue = searchParams.get("error");
  const notice = issue === "browser_mismatch"
    ? "This browser couldn’t match the link to your request. Request a new email and use its code here instead."
    : issue === "link_expired"
      ? "That reset link expired or was already used. Request a new email."
      : issue ? "We couldn’t finish checking the link. Request a new email and use its code here if available." : "";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setLoading(true);
    setError("");
    const address = email.trim();
    try {
      if (enterCode) {
        const { data, error: failure } = await supabase.auth.verifyOtp({
          email: address, token: code.trim(), type: "recovery",
        });
        if (failure || !data.session) {
          setCode("");
          setError(failure?.status === 429 ? "Too many attempts. Wait before trying again."
            : "We couldn’t verify that code. Check the email address and newest code, or request a new email.");
          return;
        }
        window.location.replace("/reset-password");
        return;
      }
      const { error: failure } = await supabase.auth.resetPasswordForEmail(address, {
        redirectTo: authCallbackUrl("/reset-password"),
      });
      if (failure) {
        setError(failure.status === 429 ? "Please wait before requesting another email."
          : "We couldn’t request a reset. Please try again later.");
        return;
      }
      setSent(true);
      setEnterCode(true);
    } catch {
      setError("Couldn’t reach the sign-in service. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  function switchMode() {
    setCode("");
    setError("");
    setSent(false);
    setEnterCode(!enterCode);
  }

  return (
    <div className="relative w-full max-w-md">
      <div className="text-center mb-10">
        <Link href="/" className="inline-flex flex-col items-center gap-3">
          <KebuMark size={64} />
          <span
            className="text-3xl font-bold uppercase tracking-[0.16em]"
            style={{ fontFamily: "var(--font-fraunces)", color: KEBU.black }}
          >
            Kebu
          </span>
        </Link>
      </div>

      <div
        className="rounded-2xl p-8 bg-white"
        style={{ border: `1px solid ${KEBU.border}`, boxShadow: "0 16px 40px rgba(255,85,0,0.08)" }}
      >
        <h1 className="text-2xl font-bold mb-2" style={{ fontFamily: "var(--font-fraunces)", color: KEBU.black }}>
          Forgot password
        </h1>
        <p className="text-sm mb-8" style={{ color: KEBU.muted }}>
          {enterCode ? "Enter the code from your newest reset email. If it only contains a link, open it in the browser where you requested it." : "Enter your email to request a password reset."}
        </p>

        {notice && !enterCode ? (
          <div role="alert" className="rounded-xl px-4 py-3 text-sm mb-6" style={{ background: KEBU.errorBg, color: KEBU.errorText }}>
            {notice}
          </div>
        ) : null}

        {error ? (
          <div role="alert" className="rounded-xl px-4 py-3 text-sm mb-6" style={{ background: KEBU.errorBg, color: KEBU.errorText }}>
            {error}
          </div>
        ) : null}

        {sent ? (
          <div
            className="rounded-xl px-4 py-3 text-sm mb-6"
            style={{ background: "rgba(255,85,0,0.1)", color: KEBU.black }}
            role="status"
          >
            If an account exists, check your inbox. Keep this page open.
          </div>
        ) : null}
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
            <div>
              <label htmlFor="recovery-email" className="block text-sm font-semibold mb-2" style={{ color: KEBU.black }}>
                Email
              </label>
              <input
                id="recovery-email" disabled={loading} type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                placeholder="you@example.com"
                className="w-full rounded-xl px-4 py-3 text-sm bg-white"
                style={{ border: `1px solid ${KEBU.border}`, color: KEBU.black }}
              />
            </div>
            {enterCode && (
              <div>
                <label htmlFor="recovery-code" className="block text-sm font-semibold mb-2">Email code</label>
                <input id="recovery-code" inputMode="numeric" autoComplete="one-time-code"
                  pattern="[0-9]{6,10}" required maxLength={10} disabled={loading}
                  title="Enter the digits from your reset email" value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\s/g, ""))}
                  className="w-full rounded-xl px-4 py-3 bg-white tracking-widest"
                  style={{ border: `1px solid ${KEBU.border}`, color: KEBU.black }} />
              </div>
            )}
            <button
              type="submit"
              disabled={loading}
              className="w-full font-bold py-3.5 rounded-xl transition-all hover:brightness-110 disabled:opacity-60"
              style={{ background: KEBU.orange, color: KEBU.white }}
            >
              {enterCode ? (loading ? "Checking…" : "Verify code") : (loading ? "Sending…" : "Send reset email")}
            </button>
            <button type="button" disabled={loading} onClick={switchMode} className="w-full text-sm font-semibold py-2">
              {enterCode ? "Request another email" : "I already have a code"}
            </button>
          </form>

        <p className="text-center text-sm mt-6" style={{ color: KEBU.muted }}>
          <Link href="/login" className="font-semibold" style={{ color: KEBU.orange }}>
            Back to sign in
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function ForgotPasswordPage() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4" style={{ background: KEBU.bright }}>
      <div
        className="pointer-events-none fixed inset-0"
        style={{
          background: `radial-gradient(ellipse 70% 50% at 80% 0%, rgba(255,85,0,0.18), transparent 55%), radial-gradient(ellipse 50% 40% at 0% 100%, rgba(225,6,0,0.1), transparent 50%)`,
        }}
        aria-hidden
      />
      <Suspense fallback={<div className="text-sm" style={{ color: KEBU.muted }}>Loading…</div>}>
        <ForgotPasswordForm />
      </Suspense>
    </div>
  );
}
