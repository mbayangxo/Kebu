import type { NextConfig } from "next";

const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
] as const;

const NO_STORE = "private, no-cache, no-store, max-age=0, must-revalidate";

const nextConfig: NextConfig = {
  serverExternalPackages: ["playwright", "playwright-core", "@sparticuz/chromium"],
  outputFileTracingIncludes: { "/api/generation/**": ["./node_modules/@sparticuz/chromium/bin/**/*"], "/api/cron/creative-generation": ["./node_modules/@sparticuz/chromium/bin/**/*"] },
  experimental: { turbopackFileSystemCacheForBuild: false, cpus: 1 },
  images: {
    formats: ["image/avif", "image/webp"],
    // Next 16's default loader refuses to optimize ANY local image that has a
    // query string ("next-image-unconfigured-localpatterns") unless
    // `localPatterns` explicitly allows it — and once `localPatterns` is set
    // at all, it becomes the allowlist for every local image in the app, not
    // just the one path that needed it. Builder template assets under
    // /public/templates carry a cache-busting `?v=...` query string (see
    // lib/create/maylecor-defaults.ts); other local assets across the app
    // (favicons, uploads referenced by local path, etc.) carry none. `/**`
    // with no `search` restriction keeps every local path optimizable
    // (the pre-existing, permissive default) while also allowing the
    // versioned template paths that were previously rejected.
    localPatterns: [{ pathname: "/**" }],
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
      // Fingerprinted Next assets — safe to cache forever.
      {
        source: "/_next/static/:path*",
        headers: [
          ...SECURITY_HEADERS,
          { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
        ],
      },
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
