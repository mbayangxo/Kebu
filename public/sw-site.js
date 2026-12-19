/**
 * Offline assist for published sites. Let the browser handle media caching,
 * validators and byte ranges. Never replay previously authorized site content.
 */
self.addEventListener("install",event=>event.waitUntil(self.skipWaiting()));
self.addEventListener("activate",event=>event.waitUntil((async()=>{
  const keys=await caches.keys();
  await Promise.all(keys.filter(k=>/^kebu-site-(html-)?v[123]$/.test(k)).map(k=>caches.delete(k)));
  await self.clients.claim();
})()));

self.addEventListener("fetch",event=>{
  const req=event.request;
  if(req.method!=="GET"||req.mode!=="navigate")return;
  const url=new URL(req.url);
  if(url.origin!==self.location.origin||!url.pathname.startsWith("/sites/"))return;
  event.respondWith(fetch(req).catch(()=>new Response(
    "<!doctype html><title>Offline</title><main><h1>You are offline</h1><p>Reconnect and reload to see this site.</p></main>",
    {status:503,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}}
  )));
});
