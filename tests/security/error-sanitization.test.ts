import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Regression guard for a real, confirmed bug (the 2026-12-02 bug sweep):
 * `lib/sanitize-error.ts` exports `sanitizeApiError()`, a function that
 * strips internal implementation detail (developer "Apply migration..."
 * hints, raw Postgres/Supabase errors, stack traces, filesystem paths,
 * internal hostnames) from a caught exception's `.message` before it is
 * shown to an end user — but at the time of the sweep it was never called
 * anywhere, and 30+ `app/api/**\/route.ts` files returned a raw
 * `error.message` / `err.message` straight to the client.
 *
 * This is a static source scan, in the same spirit as
 * `tests/shop/client-cart-no-server-only-imports.test.ts`: it does not
 * parse the TypeScript AST, it looks for the textual shape of the bug.
 * For every `app/api/**\/route.ts` file, it finds every `<ident>.message`
 * (or `<ident>?.message`) access where `<ident>` looks like a caught
 * exception (contains "err"/"Err"/"Error", or is the bare `e`), and
 * requires each one to be either:
 *
 *   - a pure condition check (`.message.includes(...)`, `===`/`!==`
 *     against a literal, or an argument to a `.test(...)` regex call) —
 *     these never put the raw text in a response;
 *   - inside a `sanitizeApiError(...)` call — the whole point;
 *   - inside an internal-only sink (`logCreate`, `console.*`,
 *     `platformLog.*`, `recordPlatformCronRun`) that never reaches the
 *     HTTP client; or
 *   - explicitly allowlisted below, with a one-line reason, because it is
 *     a value that is safe by construction for a different reason (e.g.
 *     an exact-literal comparison, or a value already piped through a
 *     local helper that itself only returns one of a few fixed strings).
 *
 * Anything else fails the test by name and line number. When fixing a new
 * route, prefer wrapping the exposure in `sanitizeApiError(...)` over
 * adding to the allowlist — the allowlist is for cases where sanitizing
 * would be wrong or redundant, not a way to silence the test.
 */

const ROOT = join(__dirname, "..", "..");
const API_DIR = join(ROOT, "app", "api");

const ERRLIKE_IDENT = /err/i;

function identLooksLikeError(ident: string): boolean {
  return ident === "e" || ERRLIKE_IDENT.test(ident);
}

/** True if `pos` (the index right after ".message") is immediately followed
 * by a pattern that only ever reads `.message` as part of a boolean test,
 * never puts it in a response: `.includes(`, `?.includes(`, `.startsWith(`,
 * `?.startsWith(`, or an exact `===`/`!==` comparison against a literal. */
function hasSafeSuffix(source: string, pos: number): boolean {
  const tail = source.slice(pos, pos + 24);
  if (/^\??\.(includes|startsWith)\(/.test(tail)) return true;
  if (/^\s*(===|!==)\s*["']/.test(tail)) return true;
  return false;
}

/** True if `matchStart` falls inside the balanced-paren argument list of a
 * call whose open paren is found by `openParenRe` (e.g. `sanitizeApiError(`
 * or `.test(`) somewhere before it in `source`. */
function isInsideCall(source: string, matchStart: number, openParenRe: RegExp): boolean {
  const re = new RegExp(openParenRe.source, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    const openIdx = m.index + m[0].length - 1; // index of the "("
    if (openIdx > matchStart) break;
    let depth = 1;
    let i = openIdx + 1;
    while (i < source.length && depth > 0) {
      if (source[i] === "(") depth++;
      else if (source[i] === ")") depth--;
      i++;
    }
    const closeIdx = i; // one past the matching ")"
    if (matchStart >= openIdx && matchStart < closeIdx) return true;
  }
  return false;
}

const SANITIZE_CALL_RE = /sanitizeApiError\(/;
const TEST_CALL_RE = /\.test\(/;
const SAFE_SINK_RE =
  /(?:logCreate|console\.(?:log|warn|error|info|debug)|platformLog\.(?:info|warn|error)|recordPlatformCronRun)\(/;

/**
 * Explicit allowlist. Each entry is a file (relative to the repo root) and
 * a 1-based line number for one match this test would otherwise flag, with
 * the reason it is safe left as-is. Keep this list narrow — it should only
 * grow when sanitizing truly would be wrong or redundant, never to silence
 * a real finding.
 */
const ALLOWLIST: Record<string, { line: number; reason: string }[]> = {
  "app/api/businesses/route.ts": [
    {
      line: 39,
      reason:
        "passed only to the local missingTableMessage() helper, which maps known schema-missing errors to one of a few fixed safe strings or null — it never returns the raw message",
    },
    {
      line: 57,
      reason:
        "same missingTableMessage() helper as above, called for the businesses table lookup — never returns the raw message",
    },
  ],
  "app/api/studio/sticker-collections/route.ts": [
    {
      line: 31,
      reason:
        "passed only to the local tableMissing() helper (same shape as missingTableMessage() above), which maps known schema-missing errors to a boolean used to pick one of a few fixed safe strings — never returns the raw message",
    },
    {
      line: 68,
      reason:
        "same local tableMissing() helper as above, called for the sticker-collection insert — never returns the raw message",
    },
  ],
  "app/api/studio/sticker-collections/[id]/route.ts": [
    {
      line: 29,
      reason:
        "passed only to the local tableMissing() helper (same shape as missingTableMessage() in app/api/businesses/route.ts), which maps known schema-missing errors to a boolean used to pick one of a few fixed safe strings — never returns the raw message",
    },
    {
      line: 67,
      reason:
        "same local tableMissing() helper as above, called for the sticker-collection update — never returns the raw message",
    },
    {
      line: 83,
      reason:
        "same local tableMissing() helper as above, called for the sticker-collection delete — never returns the raw message",
    },
  ],
  "app/api/projects/[id]/assets/upload/route.ts": [
    {
      line: 169,
      reason:
        "passed to the friendlyUploadError() helper, which pattern-matches known Supabase Storage failures into fixed safe strings and falls back to sanitizeApiError internally",
    },
  ],
  "app/api/dev/assets/route.ts": [
    {
      line: 140,
      reason:
        "lowercased copy used only to pattern-match known upload failure classes into one of a few fixed safe strings; the raw value is separately sanitized where it is exposed as `detail`",
    },
  ],
  "app/api/studio/upload/route.ts": [
    {
      line: 152,
      reason:
        "lowercased copy used only to pattern-match known upload failure classes (bucket missing, etc.); the raw fallback branch below is wrapped in sanitizeApiError",
    },
  ],
  "app/api/cron/platform-worker/route.ts": [
    {
      line: 26,
      reason:
        "used only to populate the internal recordPlatformCronRun log field a few lines below; the client response is always the fixed generic \"Worker execution failed.\" message, never this value",
    },
  ],
  "app/api/admin/shop-orders/[id]/refund/route.ts": [
    {
      line: 63,
      reason:
        "passed only to the local knownWalletRefundMessage() helper, which maps the raw RPC error to one of a few fixed safe strings (or undefined) and never returns the raw message",
    },
  ],
  "app/api/yande/assist/route.ts": [
    {
      line: 62,
      reason:
        "e.message here is only ever AiDisabledError's own fixed, static message (\"AI is turned off for your account...\"), written by this codebase, never a raw DB/provider error — safe by construction",
    },
  ],
  "app/api/mcp/route.ts": (() => {
    // Every `if (error) throw new Error(error.message);` in this file
    // re-throws into the single top-level catch at the bottom of POST(),
    // which already does
    // `const msg = sanitizeApiError(e instanceof Error ? e.message : undefined, "Internal error")`
    // before handing `msg` to the client via `err(id, -32603, msg)`. The
    // raw message never reaches the client unsanitized.
    const reason =
      "re-thrown into this file's single top-level catch, which already runs the message through sanitizeApiError before it reaches the client (see the `const msg = sanitizeApiError(...)` line)";
    const rethrowLines = [
      475, 485, 499, 514, 524, 536, 549, 556, 574, 584, 603, 620, 635, 649, 678, 688, 708, 721, 733, 751, 765, 777,
    ].map((line) => ({ line, reason }));
    return [
      ...rethrowLines,
      {
        line: 699,
        reason:
          "lookupError?.message is used only as the fallback operand of `??`, never itself returned — the literal \"Business not found\" (or the re-thrown Supabase error, covered by the rethrowLines reason above) is what the top-level catch's sanitizeApiError(...) call actually sees",
      },
      {
        line: 923,
        reason:
          "e.message here is an AiAuthorizationError/McpAuthorizationError's own message, which is always one of this file's own fixed, static strings (e.g. \"Not authorized for this project\") written by this route's own code, never a raw DB/provider error — safe by construction, deliberately returned unsanitized so a legitimate scoped caller can tell \"your token can't do that\" apart from a generic internal error",
      },
    ];
  })(),
};

function isAllowlisted(relPath: string, line: number): boolean {
  const entries = ALLOWLIST[relPath];
  if (!entries) return false;
  return entries.some((e) => e.line === line);
}

function lineNumberAt(source: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i++) if (source[i] === "\n") line++;
  return line;
}

function findRouteFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      out.push(...findRouteFiles(full));
    } else if (entry === "route.ts") {
      out.push(full);
    }
  }
  return out;
}

describe("app/api routes never return a raw caught-exception message unsanitized", () => {
  const files = findRouteFiles(API_DIR);
  expect(files.length).toBeGreaterThan(300); // sanity check the walk actually found the tree

  it("every `<errIdent>.message` access is a condition check, sanitized, logged internally, or allowlisted with a reason", () => {
    const violations: string[] = [];

    for (const file of files) {
      const source = readFileSync(file, "utf8");
      const relPath = relative(ROOT, file).replace(/\\/g, "/");

      const matchRe = /([A-Za-z_][A-Za-z0-9_]*)\??\.message\b/g;
      let m: RegExpExecArray | null;
      while ((m = matchRe.exec(source))) {
        const ident = m[1];
        if (!identLooksLikeError(ident)) continue;

        const matchStart = m.index;
        const messageEnd = matchRe.lastIndex;

        if (hasSafeSuffix(source, messageEnd)) continue;
        if (isInsideCall(source, matchStart, SANITIZE_CALL_RE)) continue;
        if (isInsideCall(source, matchStart, TEST_CALL_RE)) continue;
        if (isInsideCall(source, matchStart, SAFE_SINK_RE)) continue;

        const line = lineNumberAt(source, matchStart);
        if (isAllowlisted(relPath, line)) continue;

        violations.push(
          `${relPath}:${line} — raw \`${ident}.message\` reaches outside a condition check, ` +
            `sanitizeApiError(...), or an internal logging call. Wrap it in sanitizeApiError(...) ` +
            `(from "@/lib/sanitize-error"), or add it to the ALLOWLIST in this test with a reason.`,
        );
      }
    }

    expect(violations).toEqual([]);
  });

  it("never coerces a whole caught exception with String(err)/String(error) straight into a response", () => {
    // A real instance of this bug class (app/api/resource-videos/route.ts):
    // `return NextResponse.json({ error: String(err), videos: [] }, ...)`.
    // String(err) on an Error yields "Error: <raw message>" — the same leak
    // as `.message`, just reached through a coercion the `.message` scan
    // above doesn't look for.
    const violations: string[] = [];
    const stringCoerceRe = /\bString\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)/g;

    for (const file of files) {
      const source = readFileSync(file, "utf8");
      const relPath = relative(ROOT, file).replace(/\\/g, "/");

      let m: RegExpExecArray | null;
      while ((m = stringCoerceRe.exec(source))) {
        const ident = m[1];
        if (!identLooksLikeError(ident)) continue;
        if (isInsideCall(source, m.index, SANITIZE_CALL_RE)) continue;
        if (isInsideCall(source, m.index, SAFE_SINK_RE)) continue;
        const line = lineNumberAt(source, m.index);
        if (isAllowlisted(relPath, line)) continue;
        violations.push(`${relPath}:${line} — raw \`String(${ident})\` reaches outside sanitizeApiError(...) or an internal logging call.`);
      }
    }

    expect(violations).toEqual([]);
  });

  it("the allowlist only names lines that still exist and still contain `.message`", () => {
    const stale: string[] = [];
    for (const [relPath, entries] of Object.entries(ALLOWLIST)) {
      const file = join(ROOT, relPath);
      let source: string;
      try {
        source = readFileSync(file, "utf8");
      } catch {
        stale.push(`${relPath} no longer exists`);
        continue;
      }
      const lines = source.split("\n");
      for (const { line } of entries) {
        const text = lines[line - 1];
        if (text === undefined || !/\.message\b/.test(text)) {
          stale.push(`${relPath}:${line} no longer contains ".message" — remove or update this allowlist entry`);
        }
      }
    }
    expect(stale).toEqual([]);
  });
});
