'use strict';
/* Service worker – versioned cache. Bump CACHE_VERSION whenever you change cached files. */
const CACHE_VERSION = 'v3';
const CACHE = 'portfolio-' + CACHE_VERSION;
const PRECACHE = [
  "./",
  "index.html",
  "offline.html",
  "manifest.json",
  "css/style.css",
  "css/colorswitcher.css",
  "css/portfolio.css",
  "css/skins/blue.css",
  "css/skins/blue2.css",
  "css/skins/goldenrod.css",
  "css/skins/green.css",
  "css/skins/green2.css",
  "css/skins/orange.css",
  "css/skins/pink.css",
  "css/skins/pink2.css",
  "css/skins/red.css",
  "css/skins/yellow.css",
  "js/custom.js",
  "js/colorswitcher.js",
  "js/portfolio.js",
  "js/pwa.js",
  "data/sites.json",
  "data/overrides.json",
  "images/favicon/favicon.ico",
  "images/man.jpg",
  "images/RC_Logo_Black.png",
  "images/RC_Logo_White.png",
  "img/mypicture-160x160.jpg",
  "img/mypicture.jpg",
  "img/shape1.png",
  "img/shape2.png",
  "img/shape3.png",
  "images/manifest/icon-96x96.png",
  "images/manifest/icon-192x192.png",
  "images/manifest/icon-512x512.png",
  "images/manifest/main.png",
  "fonts/icomoon_avargk.woff",
  "fonts/icomoon_avargk.ttf"
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      // allSettled: one missing file must never break the whole install
      Promise.allSettled(PRECACHE.map((url) => cache.add(new Request(url, { cache: 'reload' }))))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))) // also removes the old 'app' cache
      .then(() => self.clients.claim())
  );
});

const isFont = (url) => url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';

// Network first: always try fresh content, fall back to cache when offline
async function networkFirst(request, fallbackUrl) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put(request, response.clone());
    return response;
  } catch (err) {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (fallbackUrl) return (await cache.match(fallbackUrl)) || Response.error();
    return Response.error();
  }
}

// Stale-while-revalidate: instant from cache, refresh in the background
async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  const refresh = fetch(request).then((response) => {
    if (response && (response.ok || response.type === 'opaque')) cache.put(request, response.clone());
    return response;
  }).catch(() => null);
  return cached || (await refresh) || Response.error();
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') return;
  const url = new URL(request.url);
  if (!/^https?:$/.test(url.protocol)) return;

  // Cross-origin: only cache Google Fonts. Project thumbnails (other sites) go straight to the network.
  if (url.origin !== self.location.origin) {
    if (isFont(url)) event.respondWith(staleWhileRevalidate(request));
    return;
  }

  // Pages -> network first, offline page as last resort
  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, 'offline.html'));
    return;
  }
  // Live data (Netlify function + json snapshots) -> network first
  if (url.pathname.startsWith('/.netlify/') || /\/data\/.+\.json$/.test(url.pathname)) {
    event.respondWith(networkFirst(request));
    return;
  }
  // Everything else (css, js, images, fonts, sounds) -> stale-while-revalidate
  event.respondWith(staleWhileRevalidate(request));
});
