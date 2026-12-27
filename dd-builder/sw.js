const BUILDER_CACHE = 'dd-builder-v2';
const BUILDER_FILES = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './css/builder.css?v=1',
  './js/builder.js?v=2'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(BUILDER_CACHE).then(cache => cache.addAll(BUILDER_FILES))
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(k => k.startsWith('dd-builder-') && k !== BUILDER_CACHE)
          .map(k => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

async function networkFirst(request, fallback){
  try{
    const res = await fetch(request, { cache: 'no-store' });
    if(res && res.ok){
      const cache = await caches.open(BUILDER_CACHE);
      cache.put(request, res.clone()).catch(() => {});
    }
    return res;
  }catch(_){
    return (await caches.match(request)) || (fallback ? await caches.match(fallback) : Response.error());
  }
}

self.addEventListener('fetch', event => {
  if(event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if(url.origin !== self.location.origin) return;

  if(event.request.mode === 'navigate'){
    event.respondWith(networkFirst(event.request, './index.html'));
    return;
  }
  event.respondWith(networkFirst(event.request));
});
