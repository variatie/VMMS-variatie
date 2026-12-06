const CACHE_PREFIX='vmms-variatie-';
const CACHE=CACHE_PREFIX+'4.4.13-ais-kaartlagen-20261206';
const SCOPE=new URL(self.registration.scope);
const CORE=[
  './',
  'index.html',
  'styles.css?v=4.1.0-drive-fotoarchief-20260718',
  'seed-data.js?v=4.1.0-drive-fotoarchief-20260718',
  'drive-config.js?v=4.1.0-drive-fotoarchief-20260718',
  'restoration-data.js?v=4.1.0-drive-fotoarchief-20260718',
  'photo-library-data.js?v=4.1.0-drive-fotoarchief-20260718',
  'inspiration-data.js?v=4.1.0-drive-fotoarchief-20260718',
  'paint-restoration-data.js?v=4.1.0-drive-fotoarchief-20260718',
  'mayday-maintenance-data.js?v=4.1.0-drive-fotoarchief-20260718',
  'assistant-knowledge.js?v=4.3.0-assistent-20260924',
  'assistant-diagrams.js?v=4.4.0-assistent-20260928',
  'assistant.css?v=4.4.0-assistent-20260928',
  'drive-photo-index.js?v=4.4.13-ais-kaartlagen-20261206',
  'vendor/leaflet/leaflet.js?v=1.9.4',
  'vendor/leaflet/leaflet.css?v=1.9.4',
  'wheelhouse.css?v=4.4.13-ais-kaartlagen-20261206',
  'plotter.js?v=4.4.13-ais-kaartlagen-20261206',
  'vendor/proj4/proj4.js?v=2.15.0','vendor/dutch-waterways/router.mjs',
  'route-panel.mjs?v=4.4.13-ais-kaartlagen-20261206','route-engine.mjs','route-destinations.mjs','ais-source.mjs','ais-targets.mjs','kaart-objecten.mjs','navigation-profile.mjs','route-time.mjs',
  'spotify-premium.js?v=4.4.13-ais-kaartlagen-20261206',
  'compact-music.js?v=4.4.13-ais-kaartlagen-20261206','over-variatie.html','over-variatie.css',
  'rigging-status.js?v=4.4.13-ais-kaartlagen-20261206',
  'victron-local.js?v=4.4.13-ais-kaartlagen-20261206',
  'vaarweer.js?v=4.4.13-ais-kaartlagen-20261206',
  'agenda-core.js?v=4.4.13-ais-kaartlagen-20261206',
  'agenda-google.js?v=4.4.13-ais-kaartlagen-20261206',
  'agenda.js?v=4.4.13-ais-kaartlagen-20261206',
  'homey-local.js?v=4.4.13-ais-kaartlagen-20261206',
  'app.js?v=4.4.13-ais-kaartlagen-20261206',
  'assistant.js?v=4.4.13-ais-kaartlagen-20261206',
  'vmms-layout.css?v=4.4.13-ais-kaartlagen-20261206',
  'vmms-layout.js?v=4.4.13-ais-kaartlagen-20261206',
  'manifest.json?v=4.4.13-ais-kaartlagen-20261206',
  'vmms-logo-192.png','vmms-logo-512.png','vmms-logo-full.png','restauratieplan.html'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(CORE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

function offlineResponse() {
  return new Response('Dit onderdeel is offline niet beschikbaar.', {
    status:503, headers:{'Content-Type':'text/plain; charset=utf-8'}
  });
}

async function cacheResponse(cache, request, response) {
  // A full cache must not prevent the online response from reaching the app.
  try { await cache.put(request, response.clone()); } catch {}
}

async function networkFirst(request) {
  const cache=await caches.open(CACHE);
  let response;
  try {
    response=await fetch(request,{cache:'no-store'});
    if (response.ok) await cacheResponse(cache,request,response);
    if (response.status < 500) return response;
  } catch {}
  const exact=await cache.match(request);
  if (exact) return exact;
  const url=new URL(request.url);
  // Only the app's start page may fall back to index.html, never a JS/CSS
  // request or an unrelated page (even if it happens to be on this origin).
  if (request.mode === 'navigate' &&
      (url.pathname === SCOPE.pathname || url.pathname === SCOPE.pathname+'index.html')) {
    const index=await cache.match(new URL('index.html',SCOPE).href);
    if (index) return index;
  }
  return response || offlineResponse();
}

async function fetchImage(request, cache) {
  try {
    const response=await fetch(request);
    if (response.ok) await cacheResponse(cache,request,response);
    return response;
  } catch { return Response.error(); }
}

self.addEventListener('fetch', event => {
  const request=event.request;
  if (request.method !== 'GET') return;
  const url=new URL(request.url);
  if (url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return;
  // OAuth callbacks can contain short-lived authorization codes. Never cache or intercept.
  if (url.pathname === SCOPE.pathname + 'spotify-callback.html') return;

  if (request.destination === 'image' || /[.](?:png|jpe?g|svg|webp)$/i.test(url.pathname)) {
    const cache=caches.open(CACHE);
    const refresh=cache.then(openCache => fetchImage(request,openCache));
    event.waitUntil(refresh);
    event.respondWith(cache.then(openCache => openCache.match(request)).then(cached => cached || refresh));
  } else {
    event.respondWith(networkFirst(request));
  }
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(list=>{for(const client of list){if('focus' in client)return client.focus()}return clients.openWindow('./')}));
});
