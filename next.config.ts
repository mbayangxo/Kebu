import type { NextConfig } from "next";

const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
] as const;

const NO_STORE = "private, no-cache, no-store, max-age=0, must-revalidate";

const nextConfig: NextConfig = {
  // Private TAKK/Node staging can take this artifact without a Vercel adapter.
  ...(process.env.KEBU_STANDALONE === "1" ? { output: "standalone" } : {}),
  serverExternalPackages: [
    "playwright",
    "playwright-core",
    "@sparticuz/chromium",
    "@ffmpeg-installer/ffmpeg",
    "@ffprobe-installer/ffprobe",
  ],
  outputFileTracingIncludes: {
    "/api/may-press": [
      "./public/templates/maylecor/yaw-laa-taan-cover.png",
      "./public/templates/maylecor/press-photoshoot.png",
    ],
    "/api/generation/**": ["./node_modules/@sparticuz/chromium/bin/**/*"],
    "/api/cron/creative-generation": ["./node_modules/@sparticuz/chromium/bin/**/*"],
    // The child imports TypeScript through Node and loads the target's native ONNX binding.
    // Turbopack traces the worker entry point without following those child-process imports.
    "/api/create/segment/salient": [
      "./scripts/run-salient-segmentation-worker.mjs",
      "./lib/create/segmentation-birefnet-core.ts",
      "./node_modules/onnxruntime-node/package.json",
      "./node_modules/onnxruntime-node/dist/**/*.js",
      `./node_modules/onnxruntime-node/bin/napi-v6/${process.platform}/${process.arch}/**/*`,
      "./node_modules/onnxruntime-common/dist/cjs/**/*",
    ],
    // Real server-side video render: bundle the statically-linked ffmpeg/ffprobe
    // binaries into this route's deployed function (same class of fix as the
    // @sparticuz/chromium entries above — Next's output file tracing only follows
    // static `require`/`import`, and these binaries are resolved as a filesystem
    // path and spawned, never `require()`'d, so tracing misses them without this).
    "/api/studio/video/*/export": [
      "./node_modules/@ffmpeg-installer/**/*",
      "./node_modules/@ffprobe-installer/**/*",
    ],
  },
  // This route's own trace (verified via its route.js.nft.json) otherwise sweeps
  // in the entire repo root — the whole docs/ tree and public/ tree (~112MB of
  // markdown, audit logs, template preview images/video, fonts) that this
  // server-only render route never reads from local disk at runtime (it only
  // talks to Supabase and fetches already-validated remote media URLs). Bundling
  // that dead weight alongside the now-required ~140MB ffmpeg/ffprobe binaries
  // would push this one function's uncompressed size over Vercel's 250MB
  // per-function limit and fail the deploy, so exclude it for this route only —
  // Vercel's own documented remedy for over-inclusive tracing.
  outputFileTracingExcludes: {
    "/api/studio/video/*/export": ["./docs/**/*", "./public/**/*"],
  },
  typescript: { ignoreBuildErrors: process.env.KEBU_LOCAL_SEPARATE_TYPECHECK === "1" },
  experimental: {
    turbopackFileSystemCacheForBuild: false,
    cpus: 1,
  },
  // Dev-only: without this, a dev client reached via 127.0.0.1 (the address every
  // automated browser/Playwright driver and most local curl/testing uses) has its
  // /_next/hmr WebSocket upgrade rejected by Next 16's dev-origin guard — the
  // dev server only trusts the "Network" origin it printed at boot. The failed
  // handshake repeats every few seconds until the dev client gives up and force-
  // reloads the page, silently discarding any in-progress client-side React state
  // (e.g. a multi-step form's local state) — observed directly while driving the
  // May Lècor signup flow with Playwright against 127.0.0.1. Production is
  // unaffected: allowedDevOrigins is a `next dev`-only check.
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      { protocol: "https", hostname: "**.supabase.co" },
      { protocol: "https", hostname: "img.youtube.com" },
      { protocol: "https", hostname: "i.ytimg.com" },
      { protocol: "https", hostname: "vumbnail.com" },
      { protocol: "https", hostname: "static.wixstatic.com" },
      { protocol: "https", hostname: "static.tildacdn.com" },
      { protocol: "https", hostname: "images.unsplash.com" },
    ],
  },
  async headers() {
    return [
      // Service workers must revalidate every time or kill-switch never runs.
      {
        source: "/sw.js",
        headers: [
          ...SECURITY_HEADERS,
          { key: "Cache-Control", value: NO_STORE },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/sw-site.js",
        headers: [...SECURITY_HEADERS, { key: "Cache-Control", value: NO_STORE }],
      },
      {
        source: "/sw-kebu-app.js",
        headers: [
          ...SECURITY_HEADERS,
          { key: "Cache-Control", value: NO_STORE },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      // Published public site pages — CDN serves cached HTML for 10 min, revalidates in background.
      {
        source: "/sites/:subdomain/:path*",
        headers: [
          ...SECURITY_HEADERS,
          { key: "Cache-Control", value: "public, s-maxage=600, stale-while-revalidate=86400" },
        ],
      },
      {
        source: "/sites/:subdomain",
        headers: [
          ...SECURITY_HEADERS,
          { key: "Cache-Control", value: "public, s-maxage=600, stale-while-revalidate=86400" },
        ],
      },
      // Short-link published sites (/e/:id, /id/:id)
      {
        source: "/e/:publicId/:path*",
        headers: [
          ...SECURITY_HEADERS,
          { key: "Cache-Control", value: "public, s-maxage=600, stale-while-revalidate=86400" },
        ],
      },
      {
        source: "/id/:publicId/:path*",
        headers: [
          ...SECURITY_HEADERS,
          { key: "Cache-Control", value: "public, s-maxage=600, stale-while-revalidate=86400" },
        ],
      },
      // HTML, APIs, and app routes — never serve a stale landing / login / builder shell.
      {
        source: "/:path*",
        headers: [...SECURITY_HEADERS, { key: "Cache-Control", value: NO_STORE }],
      },
      // Fingerprinted Next assets — safe to cache forever.
      {
        source: "/_next/static/:path*",
        headers: [
          ...SECURITY_HEADERS,
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
      // Room calls need real camera/mic access; everywhere else keeps the
      // default lockdown. Must come after the catch-all above — Next.js
      // applies the later matching rule's value when the same header key
      // matches the same path from more than one entry.
      {
        source: "/rooms/:id/call",
        headers: [
          ...SECURITY_HEADERS.filter((h) => h.key !== "Permissions-Policy"),
          { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=()" },
          { key: "Cache-Control", value: NO_STORE },
        ],
      },
      // Kebu Map needs real browser geolocation ("Locate me"); everywhere
      // else keeps the default lockdown.
      {
        source: "/map",
        headers: [
          ...SECURITY_HEADERS.filter((h) => h.key !== "Permissions-Policy"),
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
          { key: "Cache-Control", value: NO_STORE },
        ],
      },
    ];
  },
};

export default nextConfig;
