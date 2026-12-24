const CACHE='jarvis-v5-9-0-image-batches';
const STATIC=['/','/index.html','/app.css?v=5.9.0','/themes.css?v=5.9.0','/app.js?v=5.9.0','/ask-images.js?v=5.9.0','/health-format.js?v=5.9.0','/growth.js?v=5.9.0','/growth.css?v=5.9.0','/health-checks.js?v=5.9.0','/health-ui.js?v=5.9.0','/manifest.webmanifest','/icon-180.png','/icon-192.png','/icon-512.png'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(CACHE).then(c=>c.addAll(STATIC)))});
self.addEventListener('activate',e=>{e.waitUntil((async()=>{for(const k of await caches.keys())if(k.startsWith('jarvis-')&&k!==CACHE)await caches.delete(k);await self.clients.claim()})())});
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.pathname.startsWith('/api/'))return;
  e.respondWith(fetch(e.request).then(r=>{if(r.ok){const copy=r.clone();caches.open(CACHE).then(c=>c.put(e.request,copy));}return r}).catch(()=>caches.match(e.request)));
});
