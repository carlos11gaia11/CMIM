/* Network-only for all authenticated/API content. Offline fallback is static and never includes account data. */
const CACHE='cmim-offline-v2';
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.add(new URL('offline.html',self.registration.scope).href)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('cmim-offline-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  const request=event.request;
  const url=new URL(request.url);
  if(request.mode!=='navigate'||request.method!=='GET'||url.origin!==self.location.origin)return;
  // Revalidate the In-House document on navigation, keeping its canonical URL.
  const inhousePath=new URL('inhouse.html',self.registration.scope).pathname;
  const response=url.pathname===inhousePath?fetch(request,{cache:'no-cache'}):fetch(request);
  event.respondWith(response.catch(()=>caches.match(new URL('offline.html',self.registration.scope).href)));
});
