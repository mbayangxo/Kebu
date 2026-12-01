/** Offline app shell for the POS register — same pattern as
 * lib/create/site-offline.ts's registerSiteOfflineCache, scoped to /pos/ so
 * it never competes with the main app's /sw-kebu-app.js (scope "/", which
 * deliberately serves signed-in app HTML network-only — wrong for a till
 * that must open with zero connectivity). The most specific matching scope
 * wins, so this and the app shell SW coexist without conflict. */
export function registerPosOfflineCache() {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  if (!window.location.pathname.startsWith("/pos/")) return;
  void navigator.serviceWorker.register("/pos-sw.js", { scope: "/pos/" }).catch(() => {
    /* optional — register still works online without it */
  });
}
