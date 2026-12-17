/**
 * Vercel injects its review toolbar into preview deployments only. Allow exactly
 * its origin there so preview QA sees the real page without CSP console errors;
 * production keeps the strict policy.
 */
export function contentSecurityPolicy(nodeEnv = process.env.NODE_ENV, vercelEnv = process.env.VERCEL_ENV): string {
  const toolbar = vercelEnv === "preview" ? " https://vercel.live" : "";
  const scriptPolicy = nodeEnv === "production"
    ? `script-src 'self' 'unsafe-inline'${toolbar}`
    : `script-src 'self' 'unsafe-inline' 'unsafe-eval'${toolbar}`;
  const framePolicy = toolbar ? `frame-src 'self'${toolbar}; ` : "";
  const connectPolicy = toolbar ? "connect-src 'self' https: wss://ws-us3.pusher.com" : "connect-src 'self' https:";
  // worker-src needs blob: for MapLibre GL's bundler-built tile-parsing worker (Kebu Map, /map).
  return "default-src 'self'; " + scriptPolicy + "; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: blob:; media-src 'self' https: blob:; font-src 'self' data: https:; " + connectPolicy + "; " + framePolicy + "worker-src 'self' blob:; frame-ancestors 'self'; base-uri 'self'; form-action 'self' https:;";
}
