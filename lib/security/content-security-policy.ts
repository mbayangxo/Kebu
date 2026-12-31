/**
 * Vercel injects its review toolbar into preview deployments only. Allow exactly
 * its origin there so preview QA sees the real page without CSP console errors;
 * production keeps the strict policy.
 */
export function contentSecurityPolicy(
  nodeEnv = process.env.NODE_ENV,
  vercelEnv = process.env.VERCEL_ENV,
  localSupabaseOrigin = process.env.KEBU_LOCAL_SUPABASE_ORIGIN,
): string {
  const toolbar = vercelEnv === "preview" ? " https://vercel.live" : "";
  // @vercel/analytics loads its dev-mode debug script directly from this origin
  // (production serves it same-origin via /_vercel/insights/script.js instead).
  const analyticsDebug = nodeEnv !== "production" ? " https://va.vercel-scripts.com" : "";
  const scriptPolicy = nodeEnv === "production"
    ? `script-src 'self' 'unsafe-inline'${toolbar}`
    : `script-src 'self' 'unsafe-inline' 'unsafe-eval'${toolbar}${analyticsDebug}`;
  const framePolicy = toolbar ? `frame-src 'self'${toolbar}; ` : "";
  // Same pattern as analyticsDebug above: a real, narrow, explicitly-opted-in dev-only
  // exception, never present in production regardless of what this process's own env holds.
  // KEBU_LOCAL_SUPABASE_ORIGIN is set only when a developer/agent has deliberately pointed
  // NEXT_PUBLIC_SUPABASE_URL at a real local Supabase stack (plain HTTP, since the bare
  // `https:` scheme wildcard below only covers hosted/TLS origins) for a genuine local
  // database-backed persistence acceptance test — a real local Postgres+Auth+Storage+REST
  // stack, never a synthetic in-memory fixture (queue item #15 / ledger row D33). Absent this
  // var (every ordinary dev session against hosted Supabase), the policy is byte-identical to
  // before this change.
  const loopbackOrigin = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):[0-9]{1,5}$/;
  const localOrigin = localSupabaseOrigin?.match(loopbackOrigin)?.[0];
  const localSupabase = nodeEnv !== "production" && localOrigin ? ` ${localOrigin}` : "";
  // blob: lets in-page decoders (glTF embedded textures, cutout exports) read
  // object URLs the page itself created; it grants no network origin.
  const connectPolicy = "connect-src 'self' blob: https:" + (toolbar ? " wss://ws-us3.pusher.com" : "") + localSupabase;
  // worker-src needs blob: for MapLibre GL's bundler-built tile-parsing worker (Kebu Map, /map).
  // img-src/media-src need the same local-origin exception as connect-src above: a photo/audio/
  // video uploaded to the local site-assets bucket is served back from this plain-HTTP origin
  // (getPublicUrl()), and without it the browser fetches the asset fine (connect-src already
  // allows it) but then silently refuses to actually render/play it — a real, reproduced gap:
  // uploading a style-reference screenshot or a Cutout Collage photo against a real local
  // Supabase stack uploads successfully but never appears in the editor canvas.
  return "default-src 'self'; " + scriptPolicy + "; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: blob:" + localSupabase + "; media-src 'self' https: blob:" + localSupabase + "; font-src 'self' data: https:; " + connectPolicy + "; " + framePolicy + "worker-src 'self' blob:; frame-ancestors 'self'; base-uri 'self'; form-action 'self' https:;";
}
