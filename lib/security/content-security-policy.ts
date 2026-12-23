/**
 * Vercel injects its review toolbar into preview deployments only. Allow exactly
 * its origin there so preview QA sees the real page without CSP console errors;
 * production keeps the strict policy.
 */
export function contentSecurityPolicy(nodeEnv = process.env.NODE_ENV, vercelEnv = process.env.VERCEL_ENV): string {
  const toolbar = vercelEnv === "preview" ? " https://vercel.live" : "";
  // @vercel/analytics loads its dev-mode debug script directly from this origin
  // (production serves it same-origin via /_vercel/insights/script.js instead).
  const analyticsDebug = nodeEnv !== "production" ? " https://va.vercel-scripts.com" : "";
  const scriptPolicy = nodeEnv === "production"
    ? `script-src 'self' 'unsafe-inline'${toolbar}`
    : `script-src 'self' 'unsafe-inline' 'unsafe-eval'${toolbar}${analyticsDebug}`;
  const framePolicy = toolbar ? `frame-src 'self'${toolbar}; ` : "";
  // blob: lets in-page decoders (glTF embedded textures, cutout exports) read
  // object URLs the page itself created; it grants no network origin.
  const connectPolicy = "connect-src 'self' blob: https:" + (toolbar ? " wss://ws-us3.pusher.com" : "");
  // worker-src needs blob: for MapLibre GL's bundler-built tile-parsing worker (Kebu Map, /map).
  return "default-src 'self'; " + scriptPolicy + "; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: blob:; media-src 'self' https: blob:; font-src 'self' data: https:; " + connectPolicy + "; " + framePolicy + "worker-src 'self' blob:; frame-ancestors 'self'; base-uri 'self'; form-action 'self' https:;";
}
