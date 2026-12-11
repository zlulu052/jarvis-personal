const APP_VERSION='5.3.4';
const CACHE=`jarvis-v${APP_VERSION.replace(/\./g,'-')}-record-library`;
const STATIC=[
  '/',
  '/index.html',
  `/app.css?v=${APP_VERSION}`,
  `/themes.css?v=${APP_VERSION}`,
  `/app.js?v=${APP_VERSION}`,
  `/manifest.webmanifest?v=${APP_VERSION}`,
  '/icon-180.png',
  '/icon-192.png',
  '/icon-512.png'
];

self.addEventListener('install',event=>{
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(STATIC)));
});

self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const key of await caches.keys())if(key!==CACHE)await caches.delete(key);
    await self.clients.claim();
  })());
});

async function networkFirst(request,navigation=false){
  const cache=await caches.open(CACHE);
  try{
    const response=await fetch(new Request(request,{cache:'no-store'}));
    if(response.ok&&response.type==='basic')await cache.put(request,response.clone());
    return response;
  }catch(error){
    const cached=await cache.match(request);
    if(cached)return cached;
    if(navigation)return (await cache.match('/index.html'))||(await cache.match('/'));
    throw error;
  }
}

self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/'))return;
  event.respondWith(networkFirst(event.request,event.request.mode==='navigate'));
});
