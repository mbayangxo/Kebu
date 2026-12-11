/**
 * Strip internal implementation details from a caught exception's message
 * before it is shown to an end user in an API response.
 *
 * Every `app/api/**\/route.ts` catch block that puts a caught error's
 * `.message` into a client-facing JSON response must pass it through this
 * function first (see `tests/security/error-sanitization.test.ts`, which
 * fails the build if one doesn't). Two classes of leak this guards against:
 *
 * 1. Deliberate internal hints we write ourselves — "Apply migration 025."
 *    style strings — which are useful to a developer re-running a local
 *    migration but meaningless (and a little alarming) to a shopper or
 *    site visitor who hits the same code path.
 * 2. Genuinely internal detail an exception can carry by accident: a raw
 *    Postgres/Supabase error, a Node filesystem/network error
 *    (ECONNREFUSED, an absolute path under /home or /tmp), or a multi-line
 *    stack trace. None of that is actionable for an end user, and all of
 *    it is information we don't want to hand to one.
 *
 * This intentionally does NOT touch messages that never reach it: a Zod
 * validation message, or any other string an API route constructs itself
 * to be user-facing, is safe by construction and should be returned as-is
 * without going through this function at all.
 */
export function sanitizeApiError(msg: string | null | undefined, fallback = "Something went wrong."): string {
  if (!msg) return fallback;

  // A stack trace's first line is sometimes a legitimate message ("Error:
  // Invalid input") but everything after the first "    at " frame is pure
  // internal call-site detail (file paths, line numbers). Drop it before
  // any other cleaning.
  const stackFrame = msg.indexOf("\n    at ");
  let cleaned = stackFrame === -1 ? msg : msg.slice(0, stackFrame);
  cleaned = (cleaned.split("\n")[0] ?? cleaned);

  cleaned = cleaned
    .replace(/\bApply migration\b[^.]*\./gi, "")
    .replace(/\bapply migration\b[^.]*\./gi, "")
    .replace(/\bRe-run APPLY_MIGRATIONS[^.]*\./gi, "")
    .replace(/\bsupabase\b[^.]*\./gi, "")
    .trim();

  if (!cleaned) return fallback;

  // Even after the cleaning above, a message can still carry internal
  // infrastructure detail that was never meant for an end user: absolute
  // filesystem paths, internal/loopback hosts, raw socket error codes, or
  // leftover stack-frame fragments. If any of that is present, don't try
  // to surgically redact it — the rest of the message isn't guaranteed to
  // be safe either, so fall back to the generic message entirely.
  const INTERNAL_DETAIL =
    /(\/(?:home|var|tmp|usr|root|etc|opt)\/\S*)|([A-Za-z]:\\\S*)|\bnode_modules\b|\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b|\blocalhost(?::\d+)?\b|\b0\.0\.0\.0\b|\bE(?:CONNREFUSED|CONNRESET|NOTFOUND|TIMEDOUT|ADDRINUSE|PIPE|ACCES|HOSTUNREACH)\b|^\s*at\s/i;
  if (INTERNAL_DETAIL.test(cleaned)) return fallback;

  return cleaned;
}
