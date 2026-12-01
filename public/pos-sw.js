/**
 * Kebu POS register — offline app shell.
 * Scope: /pos/ only (registered by lib/pos/register-sw.ts). Does not touch
 * anything outside /pos/ — the main app keeps its own /sw-kebu-app.js at
 * scope "/" unchanged.
 *
 * Strategy (same shape as public/sw-site.js's HTML handling):
 *  - HTML navigation under /pos/: network-first, cache the last good
 *    response per URL, fall back to it when offline so the register's own
 *    app shell still opens with zero connectivity.
 *  - /_next/static/ and other GET assets under /pos/: cache-first, so the
 *    JS/CSS the register needs to run is already local after first load.
 * This SW never intercepts the checkout/catalog API calls (POST, or GET to
 * /api/pos/...) — those always hit the network; the real offline behavior
 * for a sale is the IndexedDB queue in lib/pos/offline-db.ts +
 * lib/pos/sync.ts, not a cached API response.
 */
const HTML_SHELL = "kebu-pos-html-v1";
const ASSETS = "kebu-pos-assets-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== HTML_SHELL && k !== ASSETS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function isPosScope(url) {
  return url.pathname.startsWith("/pos/");
}

function isApiCall(url) {
  return url.pathname.startsWith("/api/");
}

function isDocument(req) {
  return req.destination === "document" || req.mode === "navigate";
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (isApiCall(url)) return; // always real network — never a cached/fake "sale"
  if (!isPosScope(url) && !url.pathname.startsWith("/_next/")) return;

  if (isDocument(req)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(HTML_SHELL);
        try {
          const res = await fetch(req);
          if (res.ok) void cache.put(req, res.clone());
          return res;
        } catch {
          const cached = await cache.match(req);
          return (
            cached ??
            new Response(
              "<!doctype html><title>Kebu POS · Offline</title><body style='font-family:system-ui;padding:2rem'><h1>Offline</h1><p>Open the register once online so it can be cached, then it will open offline too.</p></body>",
              { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
            )
          );
        }
      })(),
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(ASSETS);
      const cached = await cache.match(req);
      if (cached) return cached;
      try {
        const res = await fetch(req);
        if (res.ok) void cache.put(req, res.clone());
        return res;
      } catch {
        return cached ?? Response.error();
      }
    })(),
  );
});
